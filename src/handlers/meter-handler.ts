import dgram from 'node:dgram'
import { EventEmitter } from 'node:events'
import net from 'node:net'
import { createModuleLogger, type CompanionVariableValues } from '@companion-module/base'
import { meterPlanOf, mergeMeterStrips, type MeterPlan, type MeterStrip } from '../meters/plan.js'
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
/** Feedbacks subscribe in several batches, so requests wait for a quiet moment before the stream starts over. */
export const REPLAN_DELAY_MS = 100

const logger = createModuleLogger('Meters')

export interface MeterLink {
	readonly remoteAddress: string | undefined
	/** @returns false when the connection is not open, and nothing was sent */
	write(frame: Buffer): boolean
	on(event: 'connected' | 'disconnected', listener: () => void): unknown
	off(event: 'connected' | 'disconnected', listener: () => void): unknown
}

export type MeterHandlerOptions = {
	/** The console's address; packets from anywhere but it or the address the TCP connection reached are dropped. */
	host: string
	/** The shortest time between two `levels` events, in ms. */
	updateRate: number
} & (
	| {
			/** The console's native TCP port, for a connection of the handler's own. */
			port: number
	  }
	| { link: MeterLink }
)

type State = 'idle' | 'connecting' | 'streaming' | 'waiting' | 'destroyed'

/**
 * Keeps a Meter Stream to the console while any requester asks for meters: a TCP connection that asks for the union
 * of the requested strips and a UDP socket that receives them. Reconnects with backoff when the stream is lost.
 * Given a link, it asks over that connection instead, and a lost link counts as a lost stream until it comes back.
 *
 * Emits `levels` with the levels of the requested strips that changed, keyed by meter variable id, at most once per
 * update interval: the loudest level of each meter since the last update, so a short peak is not lost. When the
 * stream is lost or a connection attempt fails, every requested meter is set to the floor at once.
 */
export class MeterHandler extends EventEmitter {
	private readonly options: MeterHandlerOptions
	private readonly requests = new Map<string, readonly MeterStrip[]>()
	private plan: MeterPlan = meterPlanOf([])
	private state: State = 'idle'
	private tcp: net.Socket | undefined
	private udp: dgram.Socket | undefined
	private renewTimer: ReturnType<typeof setInterval> | undefined
	/** The connect timeout, then the watchdog. */
	private watchdog: ReturnType<typeof setTimeout> | undefined
	/** When the current connection opened or last delivered a packet; the watchdog measures silence from here. */
	private lastPacketAt = 0
	private retryTimer: ReturnType<typeof setTimeout> | undefined
	private replanTimer: ReturnType<typeof setTimeout> | undefined
	private throttle: ReturnType<typeof setTimeout> | undefined
	private backoff = FIRST_BACKOFF_MS
	/** True from a loss until the next packet, so an outage logs one warning. */
	private outage = false
	/** Set by the first packet, so a loss before it reads as a stream that could not start. */
	private everStreamed = false
	/** Set once well-formed packets from a foreign address were warned about. */
	private foreignWarned = false
	/** Set once a dropped packet was logged on the current connection. */
	private droppedLogged = false
	private heldFrame: number[] | undefined
	private readonly emitted = new Map<string, number>()
	private readonly link: MeterLink | undefined
	private readonly linkConnected = (): void => {
		if (this.state === 'connecting' && this.udp) this.begin(false)
		else this.retryNow()
	}
	private readonly linkLost = (): void => this.lose('the native connection was lost')

	constructor(options: MeterHandlerOptions) {
		super()
		this.options = options
		if ('link' in options) {
			this.link = options.link
			this.link.on('connected', this.linkConnected)
			this.link.on('disconnected', this.linkLost)
		}
	}

	/**
	 * Sets the strips one requester needs, replacing its earlier request; an empty list withdraws it. The stream opens
	 * while the union of all requests has a strip, closes when it has none, and starts over on a new connection when
	 * the union changes. Takes effect once no request came for `REPLAN_DELAY_MS`.
	 */
	request(requester: string, strips: readonly MeterStrip[]): void {
		if (strips.length > 0) this.requests.set(requester, strips)
		else this.requests.delete(requester)
		if (this.state === 'destroyed') return
		clearTimeout(this.replanTimer)
		this.replanTimer = setTimeout(() => {
			this.replanTimer = undefined
			this.replan()
		}, REPLAN_DELAY_MS)
	}

	/** @returns the last level emitted for a requested meter, or undefined before its first packet */
	level(variableId: string): number | undefined {
		return this.emitted.get(variableId)
	}

	/** Reconnects at once if the handler is waiting to retry; otherwise does nothing. */
	retryNow(): void {
		if (this.state !== 'waiting') return
		clearTimeout(this.retryTimer)
		this.retryTimer = undefined
		this.backoff = FIRST_BACKOFF_MS
		this.connect()
	}

	/** Closes both sockets and clears every timer, without emitting. Safe to call more than once. */
	destroy(): void {
		clearTimeout(this.replanTimer)
		this.replanTimer = undefined
		this.stop()
		this.state = 'destroyed'
		this.link?.off('connected', this.linkConnected)
		this.link?.off('disconnected', this.linkLost)
	}

	private replan(): void {
		const plan = meterPlanOf(mergeMeterStrips(this.requests.values()))
		if (plan.requestBody.join() === this.plan.requestBody.join()) return
		this.plan = plan
		for (const id of this.emitted.keys()) if (!plan.variableIds.includes(id)) this.emitted.delete(id)
		if (this.state === 'waiting' && plan.strips.length > 0) return
		const live = this.state === 'streaming'
		this.stop()
		if (plan.strips.length > 0) this.connect(live)
	}

	private stop(): void {
		this.closeSockets()
		clearTimeout(this.retryTimer)
		clearTimeout(this.throttle)
		this.retryTimer = undefined
		this.throttle = undefined
		this.heldFrame = undefined
		this.state = 'idle'
	}

	/**
	 * @param resume the new connection replaces a live one: its strips keep their levels, so the watchdog keeps
	 *   measuring silence from the last packet instead of giving the new connection a fresh connect timeout
	 */
	private connect(resume = false): void {
		this.state = 'connecting'
		this.droppedLogged = false
		if (resume) this.watch(Math.max(0, WATCHDOG_MS - (Date.now() - this.lastPacketAt)))

		const udp = dgram.createSocket('udp4')
		this.udp = udp
		udp.on('error', (error) => this.lose(`UDP error: ${error.message}`))
		udp.on('message', (packet, from) => this.receive(packet, from.address))
		udp.bind(0, '0.0.0.0', () => {
			if (this.udp !== udp) return
			if (this.link) {
				if (this.link.remoteAddress !== undefined) this.begin(resume)
				return
			}
			const { host, port } = this.options as { host: string; port: number }
			const tcp = net.createConnection({ host, port })
			this.tcp = tcp
			if (!resume) {
				this.watchdog = setTimeout(
					() => this.lose(`no connection to ${host}:${port} within ${CONNECT_TIMEOUT_MS / 1000} s`),
					CONNECT_TIMEOUT_MS,
				)
			}
			tcp.on('connect', () => this.begin(resume, (frame) => tcp.write(frame)))
			// The console's replies on TCP carry nothing the module needs; reading them keeps the socket from backing up.
			tcp.on('data', () => undefined)
			tcp.on('error', (error) => this.lose(`connection error: ${error.message}`))
			tcp.on('end', () => this.lose('the console closed the connection'))
			tcp.on('close', () => this.lose('the connection closed'))
		})
	}

	private begin(resume: boolean, write = (frame: Buffer): unknown => this.link?.write(frame)): void {
		const udp = this.udp
		if (!udp) return
		write(encodePortDeclaration(udp.address().port))
		write(encodeMeterRequest(METER_REPORT_ID, this.plan))
		this.renewTimer = setInterval(() => write(encodeRenewal(METER_REPORT_ID)), RENEW_INTERVAL_MS)
		if (resume) return
		clearTimeout(this.watchdog)
		this.lastPacketAt = Date.now()
		this.watch(WATCHDOG_MS)
	}

	/**
	 * Declares the stream lost once no packet arrived for `WATCHDOG_MS`. Packets only move `lastPacketAt`, since
	 * re-arming a timer for each of 50 packets a second costs more than one check that re-schedules itself.
	 */
	private watch(ms: number): void {
		this.watchdog = setTimeout(() => {
			const silent = Date.now() - this.lastPacketAt
			if (silent >= WATCHDOG_MS) this.lose(`no meter packets within ${WATCHDOG_MS / 1000} s`)
			else this.watch(WATCHDOG_MS - silent)
		}, ms)
	}

	private receive(packet: Buffer, from: string): void {
		if (this.state !== 'connecting' && this.state !== 'streaming') return
		const values = parseMeterPacket(packet, METER_REPORT_ID, this.plan)
		if (!values) {
			if (!this.droppedLogged) {
				this.droppedLogged = true
				logger.debug(`Dropped a meter packet of ${packet.length} bytes from ${from}`)
			}
			return
		}
		if (!this.fromConsole(from)) {
			if (!this.foreignWarned) {
				this.foreignWarned = true
				logger.warn(`Ignoring meter packets from ${from}: they do not come from the console at ${this.options.host}`)
			}
			return
		}
		if (this.state === 'connecting') {
			this.state = 'streaming'
			this.backoff = FIRST_BACKOFF_MS
			this.outage = false
			this.everStreamed = true
			logger.info(`Meters are streaming from ${this.options.host}`)
		}
		this.lastPacketAt = Date.now()
		const held = this.heldFrame
		this.heldFrame = held ? values.map((db, i) => Math.max(db, held[i])) : values
		if (!this.throttle) this.flush()
	}

	/** The host may be a name or another form of the address, so the address the TCP connection reached counts too. */
	private fromConsole(from: string): boolean {
		const remote = (this.link?.remoteAddress ?? this.tcp?.remoteAddress)?.replace(/^::ffff:/, '')
		return from === this.options.host || from === remote
	}

	/** Emits the held frame and holds later frames back for one update interval. */
	private flush(): void {
		const frame = this.heldFrame
		this.heldFrame = undefined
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
		this.plan.variableIds.forEach((id, i) => {
			if (this.emitted.get(id) === values[i]) return
			this.emitted.set(id, values[i])
			changed[id] = values[i]
			any = true
		})
		if (any) this.emit('levels', changed)
	}

	private lose(reason: string): void {
		if (this.state !== 'connecting' && this.state !== 'streaming') return
		this.stop()
		this.emitChanged(this.plan.variableIds.map(() => METER_FLOOR_DB))
		if (!this.outage) {
			this.outage = true
			const what = this.everStreamed ? 'stopped' : 'could not start'
			logger.warn(`Meters from ${this.options.host} ${what}: ${reason}. Retrying in the background.`)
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
