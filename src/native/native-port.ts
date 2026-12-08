import { EventEmitter } from 'node:events'
import net from 'node:net'
import type { MetaArgument, OscMessage } from 'osc'
import { createModuleLogger } from '@companion-module/base'
import type { SessionPort } from '../handlers/console-session.js'
import type { MeterLink } from '../handlers/meter-handler.js'
import { ConsoleMirror } from './console-mirror.js'
import { toNativeValue, toOscArg } from './convert.js'
import { NodeMap, walkNodeMap } from './node-map.js'
import {
	createEngineReader,
	encodeDefinitionRequest,
	encodeNameRead,
	encodeNodeRead,
	encodeNodeSet,
	encodeRootRead,
	ENGINE_SELECT,
	type EngineMessage,
	type EngineReader,
	type NodeDefinition,
} from './protocol.js'
import { PROBE_PATH, TRIAL_PATHS } from './trial-paths.js'

const logger = createModuleLogger('Native')

const CONNECT_TIMEOUT_MS = 3_000
const WALK_TIMEOUT_MS = 30_000
const FILL_TIMEOUT_MS = 10_000
const FIRST_BACKOFF_MS = 1_000
const MAX_BACKOFF_MS = 10_000

const PROBE_ADDRESS = '/?'
const FIRMWARE_PATH = '/$syscfg/$firmware'
const SERIAL_PATH = '/$syscfg/$serial'

const cachedMaps = new Map<string, NodeMap>()

export function isNativePath(path: string): boolean {
	return TRIAL_PATHS.has(path)
}

export function isDollarNode(path: string): boolean {
	return path.slice(path.lastIndexOf('/') + 1).startsWith('$')
}

/** Replies come in request order, so the oldest pending request owns the next end token. */
interface Pending {
	definitions?: NodeDefinition[]
	done?: (definitions: NodeDefinition[], value?: MetaArgument) => void
	value?: MetaArgument
	/** Own sets sent while this request was pending: its reply holds the values from before them. */
	sets?: (() => void)[]
}

/**
 * Speaks the native protocol behind the OSC port interface. On every connect it builds the Node Map, or takes it from
 * the in-memory cache when the console reports the same firmware and serial as one seen before, fills a new
 * Console Mirror with one root read and only then emits `ready`, followed by the trial's values from the mirror. A Get
 * becomes a read, a Set a set, for the nodes of the trial. Every value the console reports updates the mirror; those
 * of the trial's nodes come out as OSC messages, and so does a plain set, which the console does not echo. Everything
 * else is dropped. The probe `/?` reads a fixed node, whose answer comes back on `/?`,
 * so Liveness keeps working and the connection never idles. Reconnects with backoff after a loss, reported once as
 * an error. It also carries the Meter Stream's frames, and emits `connected` and `disconnected` for it.
 */
export class NativePort extends EventEmitter implements SessionPort, MeterLink {
	private socket: net.Socket | undefined
	private reader: EngineReader = createEngineReader()
	private nodeMap: NodeMap | undefined
	private consoleMirror: ConsoleMirror | undefined
	private filled = false
	private strays = 0
	private lastError: string | undefined
	private pending: Pending[] = []
	private connectTimer: NodeJS.Timeout | undefined
	private retryTimer: NodeJS.Timeout | undefined
	private backoff = FIRST_BACKOFF_MS
	private closed = false
	private lost = false
	private readonly warned = new Set<string>()
	private connected = false

	constructor(
		private readonly host: string,
		private readonly port: number,
	) {
		super()
	}

	get map(): NodeMap | undefined {
		return this.nodeMap
	}

	get mirror(): ConsoleMirror | undefined {
		return this.consoleMirror
	}

	get remoteAddress(): string | undefined {
		return this.connected ? this.socket?.remoteAddress : undefined
	}

	write(frame: Buffer): boolean {
		if (!this.connected) return false
		this.socket?.write(frame)
		return true
	}

	open(): void {
		this.connect()
	}

	send(msg: OscMessage): void {
		const args = msg.args === undefined ? [] : Array.isArray(msg.args) ? msg.args : [msg.args]
		const path = msg.address === PROBE_ADDRESS ? PROBE_PATH : msg.address
		const definition = this.nodeMap?.definition(path)
		if (definition === undefined || !this.socket || this.socket.connecting) return
		const { id } = definition
		const arg = (args as MetaArgument[])[0]
		if (arg === undefined) {
			this.request(encodeNodeRead(id), {})
			return
		}
		if (definition.readOnly) {
			this.warnOnce(path, `Not sending a set on ${path}: the console's node is read-only`)
			return
		}
		const value = toNativeValue(definition, arg)
		if (value === undefined) {
			this.warnOnce(path, `Not sending a set on ${path}: ${JSON.stringify(arg.value)} is no ${definition.type} value`)
			return
		}
		this.socket.write(encodeNodeSet(id, value))
		if (value.type === 'click') return
		const set = (): void => this.update(id, value)
		const last = this.pending.at(-1)
		if (last) (last.sets ??= []).push(set)
		else set()
	}

	close(): void {
		this.closed = true
		this.connected = false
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
		this.nodeMap = undefined
		this.consoleMirror = undefined
		this.filled = false
		this.pending = []
		const socket = net.createConnection({ host: this.host, port: this.port })
		this.socket = socket
		socket.setNoDelay(true)
		this.lastError = undefined
		this.deadline(socket, CONNECT_TIMEOUT_MS, `no connection to ${this.host}:${this.port}`)
		socket.on('connect', () => {
			this.deadline(socket, WALK_TIMEOUT_MS, 'the console did not describe its nodes')
			// A new connection gets no change events until it has sent a frame.
			socket.write(Buffer.from(ENGINE_SELECT))
			this.connected = true
			this.emit('connected')
			void this.start(socket)
		})
		socket.on('data', (chunk: Buffer) => this.receive(chunk))
		socket.on('error', (error) => (this.lastError = error.message))
		socket.on('close', () => {
			if (this.closed || this.socket !== socket) return
			this.drop()
			if (this.connected) {
				this.connected = false
				this.emit('disconnected')
			}
			if (!this.lost) this.emit('error', new Error(this.lastError ?? 'the console closed the native connection'))
			this.lost = true
			this.retryTimer = setTimeout(() => this.connect(), this.backoff)
			this.backoff = Math.min(this.backoff * 2, MAX_BACKOFF_MS)
		})
	}

	private async readText(path: string): Promise<string | undefined> {
		return new Promise((resolve) =>
			this.request(encodeNameRead(path), {
				done: (_, value) => resolve(value?.type === 's' && value.value !== '' ? value.value : undefined),
			}),
		)
	}

	private async start(socket: net.Socket): Promise<void> {
		const [firmware, serial] = await Promise.all([this.readText(FIRMWARE_PATH), this.readText(SERIAL_PATH)])
		if (this.socket !== socket) return
		const key = firmware && serial ? `${firmware} ${serial}` : undefined
		const cached = key === undefined ? undefined : cachedMaps.get(key)
		if (!cached) return this.buildMap(socket, key)
		this.nodeMap = cached
		logger.info(`Node Map: ${cached.size} definitions from the cache for firmware ${firmware}`)
		this.fillMirror(socket, cached, key)
	}

	private async buildMap(socket: net.Socket, key: string | undefined): Promise<void> {
		const started = Date.now()
		const map = await walkNodeMap(async (id) => this.define(id))
		if (this.socket !== socket) return
		this.nodeMap = map
		if (key) cachedMaps.set(key, map)
		logger.info(`Node Map: ${map.size} definitions, ${map.leaves} leaves, built in ${Date.now() - started} ms`)
		if (map.idOf(PROBE_PATH) === undefined) logger.warn(`The console has no ${PROBE_PATH}; Liveness cannot probe`)
		this.fillMirror(socket, map)
	}

	/** With `cacheKey`, a root read that does not match the map drops it from the cache and walks again. */
	private fillMirror(socket: net.Socket, map: NodeMap, cacheKey?: string): void {
		const started = Date.now()
		const mirror = new ConsoleMirror(map)
		this.consoleMirror = mirror
		this.strays = 0
		this.deadline(socket, FILL_TIMEOUT_MS, 'the console did not send its values')
		this.request(encodeRootRead(), {
			done: () => {
				if (this.socket !== socket) return
				clearTimeout(this.connectTimer)
				if (cacheKey && (this.strays > 0 || mirror.size !== map.leaves)) {
					logger.info(`The cached Node Map does not match the console's values; walking the tree again`)
					cachedMaps.delete(cacheKey)
					this.consoleMirror = undefined
					this.nodeMap = undefined
					this.deadline(socket, WALK_TIMEOUT_MS, 'the console did not describe its nodes')
					void this.buildMap(socket, cacheKey)
					return
				}
				this.filled = true
				logger.info(`Console Mirror: ${mirror.size} values, read in ${Date.now() - started} ms`)
				this.backoff = FIRST_BACKOFF_MS
				this.lost = false
				this.emit('ready')
				for (const path of TRIAL_PATHS) {
					const value = mirror.get(path)
					const definition = map.definition(path)
					if (value && definition) {
						this.emit('message', { address: path, args: [toOscArg(definition, value)] } satisfies OscMessage)
					}
				}
			},
		})
	}

	private deadline(socket: net.Socket, ms: number, failure: string): void {
		clearTimeout(this.connectTimer)
		this.connectTimer = setTimeout(() => {
			this.lastError = `${failure} within ${ms / 1000} s`
			socket.destroy()
		}, ms)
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
				pending?.done?.(pending.definitions ?? [], pending.value)
				pending?.sets?.forEach((set) => set())
				return
			}
			case 'value':
				if (this.pending[0]) this.pending[0].value = message.value
				this.update(message.id, message.value)
		}
	}

	private update(id: number, value: MetaArgument): void {
		if (!this.consoleMirror) return
		const path = this.consoleMirror.apply(id, value)
		if (path === undefined) this.strays++
		if (!this.filled) return
		const address = path === PROBE_PATH ? PROBE_ADDRESS : path
		const definition = path === undefined ? undefined : this.nodeMap?.definition(path)
		if (definition && address && (address === PROBE_ADDRESS || isNativePath(address))) {
			this.emit('message', { address, args: [toOscArg(definition, value)] } satisfies OscMessage)
		}
	}

	private warnOnce(path: string, message: string): void {
		if (this.warned.has(path)) return
		this.warned.add(path)
		logger.warn(message)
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
