import { EventEmitter } from 'node:events'
import net from 'node:net'
import type { MetaArgument, OscMessage } from 'osc'
import { createModuleLogger } from '@companion-module/base'
import type { SessionPort } from '../handlers/console-session.js'
import { NodeMap, walkNodeMap } from './node-map.js'
import {
	createEngineReader,
	encodeDefinitionRequest,
	encodeNodeRead,
	encodeNodeSet,
	ENGINE_SELECT,
	type EngineMessage,
	type EngineReader,
	type NodeDefinition,
} from './protocol.js'
import { PROBE_PATH, TRIAL_PATHS } from './trial-paths.js'

const logger = createModuleLogger('Native')

const CONNECT_TIMEOUT_MS = 3_000
const WALK_TIMEOUT_MS = 30_000
const FIRST_BACKOFF_MS = 1_000
const MAX_BACKOFF_MS = 10_000

const PROBE_ADDRESS = '/?'

export function isNativePath(path: string): boolean {
	return TRIAL_PATHS.has(path)
}

export function isDollarNode(path: string): boolean {
	return path.slice(path.lastIndexOf('/') + 1).startsWith('$')
}

export function nativeTwin(path: string): string | undefined {
	const slash = path.lastIndexOf('/')
	const twin = `${path.slice(0, slash)}/$${path.slice(slash + 1)}`
	return !isDollarNode(path) && isNativePath(twin) ? twin : undefined
}

/** Replies come in request order, so the oldest pending request owns the next end token. */
interface Pending {
	definitions?: NodeDefinition[]
	done?: (definitions: NodeDefinition[]) => void
}

/**
 * Speaks the native protocol behind the OSC port interface. On every connect it builds the Node Map and only then
 * emits `ready`. A Get becomes a read, a Set a set, for the nodes of the trial, and values the console reports come
 * out as OSC messages. Everything else is dropped. The probe `/?` reads a fixed node, whose answer comes back on `/?`,
 * so Liveness keeps working and the connection never idles. Reconnects with backoff after a loss, reported once as
 * an error.
 */
export class NativePort extends EventEmitter implements SessionPort {
	private socket: net.Socket | undefined
	private reader: EngineReader = createEngineReader()
	private map: NodeMap | undefined
	private pending: Pending[] = []
	private connectTimer: NodeJS.Timeout | undefined
	private retryTimer: NodeJS.Timeout | undefined
	private backoff = FIRST_BACKOFF_MS
	private closed = false
	private lost = false

	constructor(
		private readonly host: string,
		private readonly port: number,
	) {
		super()
	}

	open(): void {
		this.connect()
	}

	send(msg: OscMessage): void {
		const args = msg.args === undefined ? [] : Array.isArray(msg.args) ? msg.args : [msg.args]
		const id = this.map?.idOf(msg.address === PROBE_ADDRESS ? PROBE_PATH : msg.address)
		if (id === undefined || !this.socket || this.socket.connecting) return
		const value = (args as MetaArgument[])[0]
		if (value === undefined) {
			this.request(encodeNodeRead(id), {})
			return
		}
		const frame = encodeNodeSet(id, value)
		if (frame) this.socket.write(frame)
	}

	close(): void {
		this.closed = true
		clearTimeout(this.retryTimer)
		this.drop()
		this.emit('close')
	}

	private request(frame: Buffer, pending: Pending): void {
		this.pending.push(pending)
		this.socket?.write(frame)
	}

	private async define(id: number): Promise<NodeDefinition[]> {
		return new Promise((resolve) => this.request(encodeDefinitionRequest(id), { definitions: [], done: resolve }))
	}

	private connect(): void {
		this.reader = createEngineReader()
		this.map = undefined
		this.pending = []
		const socket = net.createConnection({ host: this.host, port: this.port })
		this.socket = socket
		socket.setNoDelay(true)
		let lastError: string | undefined
		this.connectTimer = setTimeout(() => {
			lastError = `no connection to ${this.host}:${this.port} within ${CONNECT_TIMEOUT_MS / 1000} s`
			socket.destroy()
		}, CONNECT_TIMEOUT_MS)
		socket.on('connect', () => {
			clearTimeout(this.connectTimer)
			this.connectTimer = setTimeout(() => {
				lastError = `the console did not describe its nodes within ${WALK_TIMEOUT_MS / 1000} s`
				socket.destroy()
			}, WALK_TIMEOUT_MS)
			// A new connection gets no change events until it has sent a frame.
			socket.write(Buffer.from(ENGINE_SELECT))
			void this.buildMap(socket)
		})
		socket.on('data', (chunk: Buffer) => this.receive(chunk))
		socket.on('error', (error) => (lastError = error.message))
		socket.on('close', () => {
			if (this.closed || this.socket !== socket) return
			this.drop()
			if (!this.lost) this.emit('error', new Error(lastError ?? 'the console closed the native connection'))
			this.lost = true
			this.retryTimer = setTimeout(() => this.connect(), this.backoff)
			this.backoff = Math.min(this.backoff * 2, MAX_BACKOFF_MS)
		})
	}

	private async buildMap(socket: net.Socket): Promise<void> {
		const started = Date.now()
		const map = await walkNodeMap(async (id) => this.define(id))
		if (this.socket !== socket) return
		clearTimeout(this.connectTimer)
		this.map = map
		logger.info(`Node Map: ${map.size} definitions, ${map.leaves} leaves, built in ${Date.now() - started} ms`)
		if (map.idOf(PROBE_PATH) === undefined) logger.warn(`The console has no ${PROBE_PATH}; Liveness cannot probe`)
		this.backoff = FIRST_BACKOFF_MS
		this.lost = false
		this.emit('ready')
	}

	private receive(chunk: Buffer): void {
		for (const message of this.reader.push(chunk)) this.handle(message)
	}

	private handle(message: EngineMessage): void {
		switch (message.kind) {
			case 'definition':
				this.pending[0]?.definitions?.push(message.definition)
				return
			case 'end': {
				const pending = this.pending.shift()
				pending?.done?.(pending.definitions ?? [])
				return
			}
			case 'value': {
				const path = this.map?.pathOf(message.id)
				const address = path === PROBE_PATH ? PROBE_ADDRESS : path
				if (address && (address === PROBE_ADDRESS || isNativePath(address))) {
					this.emit('message', { address, args: [message.value] } satisfies OscMessage)
				}
			}
		}
	}

	private drop(): void {
		clearTimeout(this.connectTimer)
		const socket = this.socket
		this.socket = undefined
		if (!socket) return
		socket.removeAllListeners()
		socket.on('error', () => undefined)
		socket.destroy()
	}
}
