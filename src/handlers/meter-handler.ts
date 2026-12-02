import dgram from 'node:dgram'
import { EventEmitter } from 'node:events'
import net from 'node:net'
import type { CompanionVariableValues, ModuleLogger } from '@companion-module/base'
import type { MeterPlan } from '../meters/plan.js'
import {
	METER_FLOOR_DB,
	METER_REPORT_ID,
	encodeMeterRequest,
	encodePortDeclaration,
	encodeRenewal,
	meterValue,
	parseMeterPacket,
} from '../meters/protocol.js'

/** The console stops a report 5 s after the last renewal. */
const RENEW_INTERVAL_MS = 3_000
const CONNECT_TIMEOUT_MS = 3_000
/** Silence this long means the console rebooted or dropped the report. */
const WATCHDOG_MS = 3_000
const FIRST_BACKOFF_MS = 1_000
const MAX_BACKOFF_MS = 30_000

export interface MeterHandlerOptions {
	/** The console's IP address; packets from any other source are dropped. */
	host: string
	/** The console's native TCP port. */
	port: number
	plan: MeterPlan
	/** The shortest time between two `update-variables` events, in ms. */
	updateRate: number
	logger?: ModuleLogger
}

type State = 'idle' | 'connecting' | 'streaming' | 'waiting' | 'destroyed'

/**
 * Keeps a Meter Stream to the console: a TCP connection that asks for the plan's meters and a UDP socket that
 * receives them. Reconnects with backoff when the stream is lost.
 *
 * Emits `update-variables` with the meter variables that changed, at most once per update interval. When the stream
 * is lost, every meter variable is set to the floor at once.
 */
export class MeterHandler extends EventEmitter {
	private readonly options: MeterHandlerOptions
	private state: State = 'idle'
	private tcp: net.Socket | undefined
	private udp: dgram.Socket | undefined
	private renewTimer: ReturnType<typeof setInterval> | undefined
	/** The connect timeout, then the watchdog. */
	private watchdog: ReturnType<typeof setTimeout> | undefined
	private retryTimer: ReturnType<typeof setTimeout> | undefined
	private throttle: ReturnType<typeof setTimeout> | undefined
	private backoff = FIRST_BACKOFF_MS
	/** True from a loss until the next packet, so an outage logs one warning. */
	private outage = false
	/** Set once a dropped packet was logged on the current connection. */
	private droppedLogged = false
	private latestFrame: number[] | undefined
	private readonly emitted = new Map<string, number>()

	constructor(options: MeterHandlerOptions) {
		super()
		this.options = options
	}

	/** Opens the stream. Does nothing unless the handler is new. */
	start(): void {
		if (this.state === 'idle') this.connect()
	}

	/** Reconnects at once if the handler is waiting to retry; otherwise does nothing. */
	retryNow(): void {
		if (this.state !== 'waiting') return
		clearTimeout(this.retryTimer)
		this.retryTimer = undefined
		this.connect()
	}

	/** Closes both sockets and clears every timer, without emitting. Safe to call more than once. */
	destroy(): void {
		this.state = 'destroyed'
		this.closeSockets()
		clearTimeout(this.retryTimer)
		clearTimeout(this.throttle)
		this.retryTimer = undefined
		this.throttle = undefined
		this.latestFrame = undefined
	}

	private connect(): void {
		const { host, port, plan } = this.options
		this.state = 'connecting'
		this.droppedLogged = false

		const udp = dgram.createSocket('udp4')
		this.udp = udp
		udp.on('error', (error) => this.lose(`UDP error: ${error.message}`))
		udp.on('message', (packet, from) => this.receive(packet, from.address))
		udp.bind(0, '0.0.0.0', () => {
			if (this.udp !== udp) return
			const tcp = net.createConnection({ host, port })
			this.tcp = tcp
			this.arm(CONNECT_TIMEOUT_MS, `no connection to ${host}:${port} within ${CONNECT_TIMEOUT_MS / 1000} s`)
			tcp.on('connect', () => {
				tcp.write(encodePortDeclaration(udp.address().port))
				tcp.write(encodeMeterRequest(METER_REPORT_ID, plan))
				this.renewTimer = setInterval(() => tcp.write(encodeRenewal(METER_REPORT_ID)), RENEW_INTERVAL_MS)
				this.arm(WATCHDOG_MS, `no meter packets within ${WATCHDOG_MS / 1000} s`)
			})
			// The console's replies on TCP carry nothing the module needs; reading them keeps the socket from backing up.
			tcp.on('data', () => undefined)
			tcp.on('error', (error) => this.lose(`connection error: ${error.message}`))
			tcp.on('end', () => this.lose('the console closed the connection'))
			tcp.on('close', () => this.lose('the connection closed'))
		})
	}

	/** (Re)starts the timer that declares the stream lost. */
	private arm(ms: number, reason: string): void {
		clearTimeout(this.watchdog)
		this.watchdog = setTimeout(() => this.lose(reason), ms)
	}

	private receive(packet: Buffer, from: string): void {
		if (this.state !== 'connecting' && this.state !== 'streaming') return
		const values = from === this.options.host ? parseMeterPacket(packet, METER_REPORT_ID, this.options.plan) : undefined
		if (!values) {
			if (!this.droppedLogged) {
				this.droppedLogged = true
				this.options.logger?.debug(`Dropped a meter packet of ${packet.length} bytes from ${from}`)
			}
			return
		}
		if (this.state === 'connecting') {
			this.state = 'streaming'
			this.backoff = FIRST_BACKOFF_MS
			this.outage = false
			this.options.logger?.info(`Meters are streaming from ${this.options.host}`)
		}
		this.arm(WATCHDOG_MS, `no meter packets within ${WATCHDOG_MS / 1000} s`)
		this.latestFrame = values
		if (!this.throttle) this.flush()
	}

	/** Emits the latest frame and holds later frames back for one update interval. */
	private flush(): void {
		const frame = this.latestFrame
		this.latestFrame = undefined
		if (!frame) return
		this.emitChanged(frame.map(meterValue))
		this.throttle = setTimeout(() => {
			this.throttle = undefined
			this.flush()
		}, this.options.updateRate)
	}

	private emitChanged(values: readonly number[]): void {
		const changed: CompanionVariableValues = {}
		let any = false
		this.options.plan.variableIds.forEach((id, i) => {
			if (this.emitted.get(id) === values[i]) return
			this.emitted.set(id, values[i])
			changed[id] = values[i]
			any = true
		})
		if (any) this.emit('update-variables', changed)
	}

	private lose(reason: string): void {
		if (this.state !== 'connecting' && this.state !== 'streaming') return
		this.closeSockets()
		clearTimeout(this.throttle)
		this.throttle = undefined
		this.latestFrame = undefined
		this.emitChanged(this.options.plan.variableIds.map(() => METER_FLOOR_DB))
		if (!this.outage) {
			this.outage = true
			this.options.logger?.warn(`Meters from ${this.options.host} stopped: ${reason}. Retrying in the background.`)
		}
		this.state = 'waiting'
		this.retryTimer = setTimeout(() => {
			this.retryTimer = undefined
			this.connect()
		}, this.backoff)
		this.backoff = Math.min(this.backoff * 2, MAX_BACKOFF_MS)
	}

	private closeSockets(): void {
		clearInterval(this.renewTimer)
		clearTimeout(this.watchdog)
		this.renewTimer = undefined
		this.watchdog = undefined
		if (this.tcp) {
			this.tcp.removeAllListeners()
			this.tcp.destroy()
			this.tcp = undefined
		}
		if (this.udp) {
			this.udp.removeAllListeners()
			this.udp.close()
			this.udp = undefined
		}
	}
}
