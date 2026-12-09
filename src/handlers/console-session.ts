import type { MetaArgument, OscMessage } from 'osc'
import osc from 'osc'
import debounceFn, { type DebouncedFunction } from 'debounce-fn'
import { createModuleLogger } from '@companion-module/base'
import type { FeedbackId } from '../feedbacks/utils.js'
import type { ModelSpec } from '../models/types.js'
import type { WingConfig } from '../config.js'
import type { DeskContext, DeskOsc } from '../desk-context.js'
import { FeedbackPaths } from '../state/index.js'
import { Liveness } from './liveness.js'
import { StartupRequests, type PrefetchConfig } from './startup-requests.js'
import { NativePort, type CopiedLeaf } from '../native/native-port.js'
import { Library } from '../commands/control.js'

const logger = createModuleLogger('Connection')

const SETTLE_TIMEOUT_MS = 1_000

// The console answers the liveness probe on /*; /? is accepted too in case a firmware echoes the query's address
export const IDENTITY_ADDRESSES: ReadonlySet<string> = new Set(['/*', '/?'])

export type SessionStatus =
	| { state: 'connecting' }
	| { state: 'ok' }
	| { state: 'no-answer' }
	| { state: 'failed'; message: string }
	| { state: 'closed' }

export interface SessionPort {
	/** `heard`: any bytes from the console; the native probe's reply queues behind every request sent before it, so a walk can hold it for seconds. */
	on(event: 'ready' | 'close' | 'heard', listener: () => void): unknown
	on(event: 'error', listener: (err: Error) => void): unknown
	on(event: 'message', listener: (msg: OscMessage) => void): unknown
	on(event: 'removed', listener: (paths: readonly string[]) => void): unknown
	send(msg: OscMessage): void
	close(): void
}

export interface SessionHooks {
	status(status: SessionStatus): void
	/** Incoming messages, batched; feedbacks are checked after this returns. */
	messages(batch: ReadonlySet<OscMessage>): void
	/** Runs after the session requested its paths on every ready and recovery. */
	refetch(): void
	/** Paths that left the native Node Map, such as the slots of a model swapped out; feedbacks are checked after this returns. */
	removed(paths: readonly string[]): void
}

export type SessionConfig = Pick<WingConfig, 'subscriptionInterval' | 'prefetchVariablesOnStartup' | 'protocol'> &
	PrefetchConfig

export interface SessionOptions {
	model: ModelSpec
	config: SessionConfig
	hooks: SessionHooks
	osc: Pick<DeskOsc, 'read'>
	recheck: DeskContext['recheck']
	openPort?: (remoteAddress: string, remotePort: number) => SessionPort
}

export interface GetOptions {
	/** `?` lists a node's children, `*` asks for its data */
	node?: '?' | '*'
	quiet?: boolean
}

/** Plain gets that bypass the request queue. */
export type ConsoleWire = Pick<ConsoleSession, 'get'> & Partial<Pick<ConsoleSession, 'reportsPlainChanges'>>

export function openUdpPort(remoteAddress: string, remotePort: number): SessionPort {
	const port = new osc.UDPPort({
		localAddress: '0.0.0.0',
		localPort: 0,
		remoteAddress,
		remotePort,
		broadcast: true,
		metadata: true,
	})
	port.open()
	return port
}

export function openNativePort(remoteAddress: string, remotePort: number): SessionPort {
	const port = new NativePort(remoteAddress, remotePort)
	port.open()
	return port
}

/**
 * One connection to the console: the socket, the Subscription, Liveness, and the paths the module needs, which it
 * requests again on every ready and every recovery so values changed during an outage show up.
 */
export class ConsoleSession {
	readonly feedbackPaths = new FeedbackPaths()
	private openedPort: SessionPort | undefined
	private closed = false
	private renewalTimer?: NodeJS.Timeout
	private readonly liveness = new Liveness(() => this.sendProbe(), {
		alive: (recovered) => this.alive(recovered),
		timeout: () => this.hooks.status({ state: 'no-answer' }),
	})
	private readonly startupRequests: StartupRequests
	private batch = new Set<OscMessage>()
	private readonly debounceBatch: DebouncedFunction<[], void>
	private readonly changedFeedbacks = new Set<FeedbackId>()
	private readonly debounceFeedbackCheck: DebouncedFunction<[], void>
	private readonly model: ModelSpec
	private readonly config: SessionConfig
	private readonly hooks: SessionHooks
	private readonly osc: SessionOptions['osc']
	private readonly recheck: SessionOptions['recheck']
	private readonly openPort: NonNullable<SessionOptions['openPort']>

	constructor(options: SessionOptions) {
		this.model = options.model
		this.config = options.config
		this.hooks = options.hooks
		this.osc = options.osc
		this.recheck = options.recheck
		this.openPort = options.openPort ?? (this.native ? openNativePort : openUdpPort)
		this.startupRequests = new StartupRequests(this)
		this.debounceBatch = debounceFn(() => this.handOnBatch(), { wait: 20, maxWait: 100, before: false, after: true })
		this.debounceFeedbackCheck = debounceFn(
			() => {
				const ids = [...this.changedFeedbacks]
				this.changedFeedbacks.clear()
				this.recheck(...ids)
			},
			{ wait: 100, maxWait: 500, before: true, after: true },
		)
	}

	get port(): SessionPort | undefined {
		return this.openedPort
	}

	open(remoteAddress: string, remotePort: number): void {
		if (this.native) {
			logger.info(`Opening native connection to ${remoteAddress}:${remotePort}`)
		} else {
			logger.info(`Opening OSC connection to ${remoteAddress}:${remotePort}`)
		}
		const port = this.openPort(remoteAddress, remotePort)
		this.openedPort = port
		// Node delivers the old socket's close after a new session has started, so a closed session ignores its port
		port.on('ready', () => {
			if (this.closed) return
			this.hooks.status({ state: 'connecting' })
			if (!this.native) this.startRenewal()
			this.refetch()
			this.liveness.start()
		})
		port.on('error', (err: Error) => {
			if (this.closed) return
			logger.error(`${this.native ? 'Native' : 'OSC'} error: ${err.message}`)
			this.liveness.forgetAnswer()
			this.hooks.status({ state: 'failed', message: err.message })
		})
		port.on('close', () => {
			if (this.closed) return
			logger.info('OSC connection closed')
			this.stopTimers()
			this.hooks.status({ state: 'closed' })
		})
		port.on('heard', () => {
			if (!this.closed) this.liveness.heard()
		})
		port.on('removed', (paths: readonly string[]) => {
			if (this.closed) return
			// Values that came before the new definitions were filed under the old paths.
			const gone = new Set(paths)
			for (const msg of this.batch) if (gone.has(msg.address)) this.batch.delete(msg)
			this.hooks.removed(paths)
			this.checkFeedbacksOf(paths)
		})
		port.on('message', (msg: OscMessage) => {
			if (this.closed) return
			this.liveness.heard()
			this.batch.add(msg)
			this.debounceBatch()
		})
	}

	close(): void {
		this.closed = true
		this.stopTimers()
		this.debounceBatch.cancel()
		this.debounceFeedbackCheck.cancel()
		this.batch.clear()
		this.changedFeedbacks.clear()
		this.openedPort?.close()
	}

	/**
	 * Whether every change of a plain value such as `/ch/1/fdr` arrives on its own path. Over OSC another client's Set
	 * arrives only on the `$` twin; over the native protocol it arrives on both.
	 */
	get reportsPlainChanges(): boolean {
		return this.native
	}

	get native(): boolean {
		return this.config.protocol === 'native'
	}

	/** In native mode the Console Mirror's value in OSC shape, without a request; undefined in OSC mode. */
	mirrored(path: string): MetaArgument | undefined {
		const port = this.openedPort
		return port instanceof NativePort && !this.closed ? port.read(path) : undefined
	}

	/** Undefined in OSC mode. */
	async copyNode(path: string): Promise<CopiedLeaf[] | undefined> {
		const port = this.openedPort
		return port instanceof NativePort && !this.closed ? port.copy(path) : undefined
	}

	pasteNode(path: string, leaves: readonly CopiedLeaf[]): void {
		const port = this.openedPort
		if (port instanceof NativePort && !this.closed) port.paste(path, leaves)
	}

	/** Resolves at once in OSC mode, and after `timeoutMs` at the latest. */
	async whenAnswered(timeoutMs = SETTLE_TIMEOUT_MS): Promise<void> {
		const port = this.openedPort
		if (!(port instanceof NativePort) || this.closed) return
		let timer: NodeJS.Timeout | undefined
		await Promise.race([port.whenAnswered(), new Promise<void>((resolve) => (timer = setTimeout(resolve, timeoutMs)))])
		clearTimeout(timer)
	}

	/** Sends nothing before `open()` or after `close()`. */
	set(path: string, value: number | string, opts?: { float?: boolean }): void {
		const args: OscMessage['args'] =
			typeof value === 'string'
				? { type: 's', value }
				: { type: opts?.float || !Number.isInteger(value) ? 'f' : 'i', value }
		if (!this.transmit({ address: path, args }, `${path} ${value}`) || this.native) return
		// the console reports a client's own OSC set on the `$` twin at most, never on the set path, so ask for the value it took
		this.transmit({ address: path, args: [] })
	}

	/** Sends nothing before `open()` or after `close()`. */
	get(path: string, opts?: GetOptions): void {
		const nativeList = opts?.node === '?' && path === Library.node
		if (this.native && opts?.node && !nativeList) return
		const args: OscMessage['args'] = opts?.node ? { type: 's', value: opts.node } : []
		this.transmit({ address: path, args }, opts?.quiet ? undefined : `${path}${opts?.node ? ` ${opts.node}` : ''}`)
	}

	/** @returns false when the port is missing, closed or failed to send */
	private transmit(msg: OscMessage, logText?: string): boolean {
		const port = this.openedPort
		if (!port || this.closed) return false
		if (logText !== undefined) logger.debug(`Sending ${this.native ? 'native' : 'OSC'} command: ${logText}`)
		try {
			port.send(msg)
			return true
		} catch (e: unknown) {
			logger.warn(`Sending ${msg.address} failed: ${e instanceof Error ? e.message : String(e)}`)
			return false
		}
	}

	private alive(recovered: boolean): void {
		this.hooks.status({ state: 'ok' })
		if (recovered) {
			this.renew()
			const port = this.openedPort
			if (port instanceof NativePort) port.reread()
			this.refetch()
		}
	}

	private refetch(): void {
		if (this.native) {
			this.get(Library.node, { node: '?' })
			this.hooks.refetch()
			return
		}
		for (const path of this.feedbackPaths.getNeededPaths()) void this.osc.read(path)
		this.startupRequests.requestNames(this.model)
		if (this.config.prefetchVariablesOnStartup) this.startupRequests.prefetchVariables(this.model, this.config)
		this.hooks.refetch()
	}

	private handOnBatch(): void {
		const batch = this.batch
		this.batch = new Set()
		this.hooks.messages(batch)
		this.checkFeedbacksOf([...batch].map((msg) => msg.address))
	}

	private checkFeedbacksOf(paths: readonly string[]): void {
		for (const path of paths) {
			const ids = this.feedbackPaths.getFeedbacks(path)
			if (ids.length === 0) continue
			ids.forEach((id) => this.changedFeedbacks.add(id))
			this.debounceFeedbackCheck()
		}
	}

	private startRenewal(): void {
		clearInterval(this.renewalTimer)
		this.renew()
		this.renewalTimer = setInterval(() => this.renew(), this.config.subscriptionInterval ?? 9000)
	}

	private renew(): void {
		if (this.native) return
		this.transmit({ address: '/*S', args: [] })
	}

	private sendProbe(): void {
		try {
			this.openedPort?.send({ address: '/?', args: [] })
		} catch {
			// A send failure surfaces as a liveness timeout.
		}
	}

	private stopTimers(): void {
		clearInterval(this.renewalTimer)
		this.renewalTimer = undefined
		this.liveness.stop()
		this.startupRequests.cancel()
	}
}
