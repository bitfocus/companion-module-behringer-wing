import { EventEmitter } from 'node:events'
import net from 'node:net'
import type { MetaArgument, OscMessage } from 'osc'
import type { SessionPort } from '../handlers/console-session.js'
import { NATIVE_NODE_IDS, NATIVE_PROBE } from './node-ids.js'
import { createEngineReader, encodeNodeRead, encodeNodeSet, type EngineReader } from './protocol.js'

const CONNECT_TIMEOUT_MS = 3_000
const FIRST_BACKOFF_MS = 1_000
const MAX_BACKOFF_MS = 10_000

const PROBE_ADDRESS = '/?'

export function isNativePath(path: string): boolean {
	return NATIVE_NODE_IDS.has(path)
}

export function isDollarNode(path: string): boolean {
	return path.slice(path.lastIndexOf('/') + 1).startsWith('$')
}

export function nativeTwin(path: string): string | undefined {
	const slash = path.lastIndexOf('/')
	const twin = `${path.slice(0, slash)}/$${path.slice(slash + 1)}`
	return !isDollarNode(path) && isNativePath(twin) ? twin : undefined
}

/**
 * Speaks the native protocol behind the OSC port interface: a Get becomes a read, a Set a set, for the nodes of the
 * trial table, and values the console reports come out as OSC messages. Everything else is dropped. The probe `/?`
 * reads a fixed node, whose answer comes back on `/?`, so Liveness keeps working and the connection never idles.
 * Reconnects with backoff after a loss, reported once as an error, and emits `ready` on every connect.
 */
export class NativePort extends EventEmitter implements SessionPort {
	private socket: net.Socket | undefined
	private reader: EngineReader = createEngineReader()
	private readonly pathById = new Map([...NATIVE_NODE_IDS].map(([path, id]) => [id, path]))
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
		const frame = this.encode(msg.address, args as MetaArgument[])
		if (frame && this.socket && !this.socket.connecting) this.socket.write(frame)
	}

	close(): void {
		this.closed = true
		clearTimeout(this.retryTimer)
		this.drop()
		this.emit('close')
	}

	private encode(address: string, args: MetaArgument[]): Buffer | undefined {
		if (address === PROBE_ADDRESS) return encodeNodeRead(NATIVE_PROBE.id)
		const id = NATIVE_NODE_IDS.get(address)
		if (id === undefined) return undefined
		if (args.length === 0) return encodeNodeRead(id)
		return encodeNodeSet(id, args[0])
	}

	private connect(): void {
		this.reader = createEngineReader()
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
			this.backoff = FIRST_BACKOFF_MS
			this.lost = false
			this.emit('ready')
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

	private receive(chunk: Buffer): void {
		for (const { id, value } of this.reader.push(chunk)) {
			const address = id === NATIVE_PROBE.id ? PROBE_ADDRESS : this.pathById.get(id)
			if (address) this.emit('message', { address, args: [value] } satisfies OscMessage)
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
