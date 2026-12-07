import type { OscMessage } from 'osc'
import osc from 'osc'
import debounceFn, { type DebouncedFunction } from 'debounce-fn'
import type { OSCSomeArguments } from '@companion-module/base'
import { createModuleLogger } from '@companion-module/base'
import type { FeedbackId } from '../feedbacks/utils.js'
import type { ModelSpec } from '../models/types.js'
import type { WingConfig } from '../config.js'
import { FeedbackPaths } from '../state/index.js'
import { Liveness } from './liveness.js'
import { StartupRequests, type PrefetchConfig } from './startup-requests.js'

const logger = createModuleLogger('Connection')

// The console answers the liveness probe on /*; /? is accepted too in case a firmware echoes the query's address
export const IDENTITY_ADDRESSES: ReadonlySet<string> = new Set(['/*', '/?'])

export type SessionStatus =
	| { state: 'connecting' }
	| { state: 'ok' }
	| { state: 'no-answer' }
	| { state: 'failed'; message: string }
	| { state: 'closed' }

export interface SessionPort {
	on(event: 'ready' | 'close', listener: () => void): unknown
	on(event: 'error', listener: (err: Error) => void): unknown
	on(event: 'message', listener: (msg: OscMessage) => void): unknown
	send(msg: OscMessage): void
	close(): void
}

export interface SessionHooks {
	status(status: SessionStatus): void
	/** Incoming messages, batched; feedbacks are checked after this returns. */
	messages(batch: ReadonlySet<OscMessage>): void
	checkFeedbacks(ids: FeedbackId[]): void
	request(path: string): void
	/** Runs after the session requested its paths on every ready and recovery. */
	refetch(): void
}

export type SessionConfig = Pick<WingConfig, 'subscriptionInterval' | 'prefetchVariablesOnStartup'> & PrefetchConfig

export interface SessionOptions {
	model: ModelSpec
	config: SessionConfig
	hooks: SessionHooks
	openPort?: (remoteAddress: string, remotePort: number) => SessionPort
}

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
	private readonly openPort: NonNullable<SessionOptions['openPort']>

	constructor(options: SessionOptions) {
		this.model = options.model
		this.config = options.config
		this.hooks = options.hooks
		this.openPort = options.openPort ?? openUdpPort
		this.startupRequests = new StartupRequests(async (...args) => this.send(...args))
		this.debounceBatch = debounceFn(() => this.handOnBatch(), { wait: 20, maxWait: 100, before: false, after: true })
		this.debounceFeedbackCheck = debounceFn(
			() => {
				const ids = [...this.changedFeedbacks]
				this.changedFeedbacks.clear()
				this.hooks.checkFeedbacks(ids)
			},
			{ wait: 100, maxWait: 500, before: true, after: true },
		)
	}

	get port(): SessionPort | undefined {
		return this.openedPort
	}

	open(remoteAddress: string, remotePort: number): void {
		logger.info(`Opening OSC connection to ${remoteAddress}:${remotePort}`)
		const port = this.openPort(remoteAddress, remotePort)
		this.openedPort = port
		// Node delivers the old socket's close after a new session has started, so a closed session ignores its port
		port.on('ready', () => {
			if (this.closed) return
			this.hooks.status({ state: 'connecting' })
			this.startRenewal()
			this.refetch()
			this.liveness.start()
		})
		port.on('error', (err: Error) => {
			if (this.closed) return
			logger.error(`OSC error: ${err.message}`)
			this.liveness.forgetAnswer()
			this.hooks.status({ state: 'failed', message: err.message })
		})
		port.on('close', () => {
			if (this.closed) return
			logger.info('OSC connection closed')
			this.stopTimers()
			this.hooks.status({ state: 'closed' })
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

	/** Sends nothing before `open()` or after `close()`. */
	async send(cmd: string, argument?: number | string, preferFloat?: boolean, preventLog = false): Promise<void> {
		const port = this.openedPort
		if (!port || this.closed) return
		let args: OSCSomeArguments = []
		if (typeof argument === 'number') {
			const type = preferFloat || !Number.isInteger(argument) ? 'f' : 'i'
			args = { type, value: argument }
		} else if (typeof argument === 'string') {
			args = { type: 's', value: argument }
		}
		if (!preventLog) logger.debug(`Sending OSC command: ${cmd}${argument === undefined ? '' : ` ${argument}`}`)
		port.send({ address: cmd, args: args })
		// the console reports a client's own set on the `$` twin at most, never on the set path, so ask for the value it took
		if (argument !== undefined) port.send({ address: cmd, args: [] })
	}

	private alive(recovered: boolean): void {
		this.hooks.status({ state: 'ok' })
		if (recovered) {
			this.renew()
			this.refetch()
		}
	}

	private refetch(): void {
		for (const path of this.feedbackPaths.getNeededPaths()) this.hooks.request(path)
		this.startupRequests.requestNames(this.model)
		if (this.config.prefetchVariablesOnStartup) this.startupRequests.prefetchVariables(this.model, this.config)
		this.hooks.refetch()
	}

	private handOnBatch(): void {
		const batch = this.batch
		this.batch = new Set()
		this.hooks.messages(batch)
		for (const msg of batch) {
			const ids = this.feedbackPaths.getFeedbacks(msg.address)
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
		this.send('/*S', undefined, undefined, true).catch(() => {})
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
