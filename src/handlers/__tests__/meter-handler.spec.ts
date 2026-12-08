import dgram from 'node:dgram'
import { EventEmitter } from 'node:events'
import net from 'node:net'
import { networkInterfaces } from 'node:os'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CompanionVariableValues } from '@companion-module/base'
import { MeterHandler, REPLAN_DELAY_MS, type MeterLink } from '../meter-handler.js'
import { buildMeterPlan } from '../../meters/plan.js'
import { METER_REPORT_ID } from '../../meters/protocol.js'
import { getDeskModel } from '../../models/index.js'
import { WingModel } from '../../models/types.js'
import { captureLogs } from '../../__tests__/log-capture.js'

const plan = buildMeterPlan(['ch'], { ...getDeskModel(WingModel.Full), channels: 2 })
const RENEWAL = 'dfd3d457494e47dfd1'
const STEP_MS = 10

interface ConsoleConnection {
	socket: net.Socket
	openedAt: number
	bytes: Buffer
	udpPort?: number
	requested: boolean
	closed: boolean
}

/** A stand-in for the console's meter service: TCP for requests, UDP packets on demand. */
interface TestConsole {
	port: number
	connections: ConsoleConnection[]
	/** Accepted connections are closed at once while set. */
	refuse: boolean
	/** Sends a packet with these levels in dB, 4 per strip, to the newest connection's declared port. */
	send(levels: number[], options?: { id?: number; strips?: number; from?: string }): Promise<void>
	close(): Promise<void>
}

async function startTestConsole(): Promise<TestConsole> {
	const connections: ConsoleConnection[] = []
	const testConsole: TestConsole = {
		port: 0,
		connections,
		refuse: false,
		send: async (levels, options = {}) => {
			const target = connections.at(-1)?.udpPort
			if (target === undefined) throw new Error('No UDP port declared')
			const strips = options.strips ?? plan.strips.length
			const buf = Buffer.alloc(4 + 22 * strips)
			buf.writeUInt32BE(options.id ?? METER_REPORT_ID)
			for (let s = 0; s < strips; s++) {
				for (let w = 0; w < 4; w++) buf.writeInt16BE(Math.round((levels[s * 4 + w] ?? -128) * 256), 4 + s * 22 + w * 2)
			}
			const udp = dgram.createSocket('udp4')
			await new Promise<void>((resolve, reject) => {
				udp.once('error', reject)
				udp.bind(0, options.from ?? '127.0.0.1', () => resolve())
			})
			await new Promise<void>((resolve) => udp.send(buf, target, '127.0.0.1', () => resolve()))
			udp.close()
		},
		close: async () => {
			for (const c of connections) c.socket.destroy()
			await new Promise<void>((resolve) => server.close(() => resolve()))
		},
	}
	const server = net.createServer((socket) => {
		const connection: ConsoleConnection = {
			socket,
			openedAt: Date.now(),
			bytes: Buffer.alloc(0),
			requested: false,
			closed: false,
		}
		connections.push(connection)
		socket.on('close', () => {
			connection.closed = true
		})
		socket.on('error', () => undefined)
		if (testConsole.refuse) {
			socket.destroy()
			return
		}
		socket.on('data', (data: Buffer) => {
			connection.bytes = Buffer.concat([connection.bytes, data])
			const unescaped = Buffer.from(connection.bytes.toString('hex').replaceAll('dfde', 'df'), 'hex')
			const at = unescaped.lastIndexOf(Buffer.from([0xdf, 0xd3, 0xd3]))
			if (at >= 0 && unescaped.length >= at + 5) connection.udpPort = unescaped.readUInt16BE(at + 3)
			const request = unescaped.lastIndexOf(Buffer.from([0xdf, 0xd3, 0xd4, 0x57, 0x49, 0x4e, 0x47, 0xdc]))
			connection.requested = request > at && unescaped.indexOf(Buffer.from([0xde, 0xdf, 0xd1]), request) >= 0
		})
	})
	await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()))
	testConsole.port = (server.address() as net.AddressInfo).port
	return testConsole
}

class TestLink extends EventEmitter implements MeterLink {
	private socket: net.Socket | undefined

	get remoteAddress(): string | undefined {
		return this.socket && !this.socket.connecting ? this.socket.remoteAddress : undefined
	}

	connect(port: number): void {
		const socket = net.createConnection({ host: '127.0.0.1', port })
		this.socket = socket
		socket.on('error', () => undefined)
		socket.on('connect', () => this.emit('connected'))
		socket.on('close', () => {
			if (this.socket !== socket) return
			this.socket = undefined
			this.emit('disconnected')
		})
	}

	write(frame: Buffer): boolean {
		if (!this.remoteAddress) return false
		this.socket?.write(frame)
		return true
	}

	close(): void {
		this.socket?.destroy()
	}
}

/** Socket callbacks only run on a real turn of the event loop. */
async function letTrafficThrough(): Promise<void> {
	for (let i = 0; i < 5; i++) await new Promise<void>((resolve) => setImmediate(resolve))
}

async function advance(ms: number): Promise<void> {
	for (let elapsed = 0; elapsed < ms; elapsed += STEP_MS) {
		await letTrafficThrough()
		await vi.advanceTimersByTimeAsync(Math.min(STEP_MS, ms - elapsed))
	}
	await letTrafficThrough()
}

async function until(predicate: () => boolean, timeout = 5_000, step = STEP_MS): Promise<void> {
	for (let elapsed = 0; ; elapsed += step) {
		await letTrafficThrough()
		if (predicate()) return
		if (elapsed >= timeout) throw new Error(`Condition not met within ${timeout} ms of fake time`)
		await vi.advanceTimersByTimeAsync(step)
	}
}

/**
 * Waits in real time with fake time standing still, for socket work that needs no timer. A busy machine can take
 * long enough to look up a host name or connect that `until` would run into the 3 s connect timeout.
 */
async function settle(predicate: () => boolean, timeout = 2_000): Promise<void> {
	const end = performance.now() + timeout
	while (!predicate()) {
		if (performance.now() > end) throw new Error(`Condition not met within ${timeout} ms of real time`)
		await new Promise<void>((resolve) => setImmediate(resolve))
	}
}

const levels = (db: number): number[] => Array<number>(plan.variableIds.length).fill(db)

describe('MeterHandler', () => {
	let testConsole: TestConsole
	let handler: MeterHandler
	const logger = captureLogs()
	let emits: CompanionVariableValues[]
	const latest = (): CompanionVariableValues => Object.assign({}, ...emits)

	function startHandler(options: { host?: string; updateRate?: number } = {}): void {
		handler = new MeterHandler({
			host: options.host ?? '127.0.0.1',
			port: testConsole.port,
			updateRate: options.updateRate ?? 100,
		})
		handler.on('levels', (values: CompanionVariableValues) => emits.push(values))
		handler.request('variables', plan.strips)
		vi.advanceTimersByTime(REPLAN_DELAY_MS)
	}

	const declared = (): boolean => {
		const newest = testConsole.connections.at(-1)
		return newest?.udpPort !== undefined && newest.requested
	}
	const open = (): ConsoleConnection[] => testConsole.connections.filter((c) => !c.closed)

	/** Starts the handler and waits for the stream to carry a first packet. */
	async function streaming(): Promise<void> {
		startHandler()
		await settle(declared)
		await testConsole.send(levels(-20))
		await until(() => latest().ch1_meter_in_l === -20)
	}

	beforeEach(async () => {
		vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] })
		testConsole = await startTestConsole()
		emits = []
	})

	afterEach(async () => {
		handler?.destroy()
		await testConsole.close()
		vi.useRealTimers()
	})

	it('declares its UDP port and requests the plan meters', async () => {
		startHandler()
		await settle(declared)
		const hex = testConsole.connections[0].bytes.toString('hex')
		expect(hex).toContain(`dfd3d457494e47dcab00ab01dedfd1`)
	})

	it('sets the meter variables from a packet, rounded to 0.5 dB and floored at -90 dB', async () => {
		startHandler()
		await settle(declared)
		await testConsole.send([-6.2, -6.3, 0, -128, -1, -2, -3, -95])
		await until(() => emits.length > 0)
		expect(emits[0]).toEqual({
			ch1_meter_in_l: -6,
			ch1_meter_in_r: -6.5,
			ch1_meter_out_l: 0,
			ch1_meter_out_r: -90,
			ch2_meter_in_l: -1,
			ch2_meter_in_r: -2,
			ch2_meter_out_l: -3,
			ch2_meter_out_r: -90,
		})
		expect(logger.info).toHaveBeenCalledOnce()
	})

	it('renews the request every 3 s', async () => {
		await streaming()
		const renewals = (): number => testConsole.connections[0].bytes.toString('hex').split(RENEWAL).length - 1
		const before = renewals()
		for (let i = 0; i < 4; i++) {
			await advance(1_500)
			await testConsole.send(levels(-20))
			await advance(1_500)
			await testConsole.send(levels(-20))
		}
		expect(renewals() - before).toBeGreaterThanOrEqual(3)
		expect(renewals() - before).toBeLessThanOrEqual(4)
	})

	describe('requests', () => {
		it('opens no connection while nothing is requested', async () => {
			handler = new MeterHandler({ host: '127.0.0.1', port: testConsole.port, updateRate: 100 })
			handler.request('variables', plan.strips)
			handler.request('variables', [])
			await advance(5_000)
			expect(testConsole.connections).toEqual([])
			expect(vi.getTimerCount()).toBe(0)
		})

		it('asks for the strips of every requester once, in strip order', async () => {
			startHandler()
			await settle(declared)
			handler.request('feedbacks', [
				{ kind: 'bus', index: 3 },
				{ kind: 'ch', index: 2 },
			])
			vi.advanceTimersByTime(REPLAN_DELAY_MS)
			await settle(() => testConsole.connections.length === 2 && declared())
			expect(testConsole.connections[0].closed).toBe(true)
			expect(testConsole.connections[1].bytes.toString('hex')).toContain('dfd3d457494e47dcab00ab01ad02dedfd1')
		})

		it('gathers requests made close together into one new connection', async () => {
			await streaming()
			handler.request('feedbacks', [{ kind: 'bus', index: 3 }])
			await advance(30)
			handler.request('feedbacks', [
				{ kind: 'bus', index: 3 },
				{ kind: 'bus', index: 4 },
			])
			await advance(30)
			handler.request('other', [{ kind: 'mtx', index: 1 }])
			await until(() => testConsole.connections.length === 2 && declared())
			await advance(500)
			expect(testConsole.connections).toHaveLength(2)
			expect(testConsole.connections[1].bytes.toString('hex')).toContain('dcab00ab01ad02ad03af00de')
		})

		it('keeps the connection when requests made close together cancel out', async () => {
			await streaming()
			handler.request('feedbacks', [{ kind: 'bus', index: 3 }])
			handler.request('feedbacks', [])
			await advance(500)
			expect(testConsole.connections).toHaveLength(1)
		})

		it('floors the meters 3 s after the last packet when a new connection for a changed request stays silent', async () => {
			await streaming()
			const lastPacketAt = Date.now()
			await advance(2_000)
			handler.request('feedbacks', [{ kind: 'bus', index: 3 }])
			await until(() => latest().ch1_meter_in_l === -90)
			expect(Date.now() - lastPacketAt).toBeGreaterThanOrEqual(2_900)
			expect(Date.now() - lastPacketAt).toBeLessThan(3_200)
		})

		it('keeps the connection when a request adds no strip', async () => {
			await streaming()
			handler.request('feedbacks', [{ kind: 'ch', index: 1 }])
			await advance(500)
			expect(testConsole.connections).toHaveLength(1)
		})

		it('closes the connection without flooring the meters when the last request is withdrawn', async () => {
			await streaming()
			handler.request('variables', [])
			await until(() => testConsole.connections[0].closed)
			expect(vi.getTimerCount()).toBe(0)
			await advance(5_000)
			expect(testConsole.connections).toHaveLength(1)
			expect(latest().ch1_meter_in_l).toBe(-20)
			expect(logger.warn).not.toHaveBeenCalled()
		})

		it('emits the levels again after a request is withdrawn and made again', async () => {
			await streaming()
			handler.request('variables', [])
			await until(() => testConsole.connections[0].closed)
			handler.request('variables', plan.strips)
			vi.advanceTimersByTime(REPLAN_DELAY_MS)
			await settle(() => testConsole.connections.length === 2 && declared())
			const count = emits.length
			await testConsole.send(levels(-20))
			await until(() => emits.length > count)
			expect(emits.at(-1)?.ch1_meter_in_l).toBe(-20)
		})

		it('tells the level of a requested meter, and nothing once its strip is withdrawn', async () => {
			await streaming()
			expect(handler.level('ch2_meter_out_r')).toBe(-20)
			expect(handler.level('bus1_meter_in_l')).toBeUndefined()
			handler.request('variables', [{ kind: 'ch', index: 1 }])
			vi.advanceTimersByTime(REPLAN_DELAY_MS)
			expect(handler.level('ch1_meter_in_l')).toBe(-20)
			expect(handler.level('ch2_meter_out_r')).toBeUndefined()
		})

		it('stops retrying when the last request is withdrawn while waiting', async () => {
			testConsole.refuse = true
			startHandler()
			await until(() => testConsole.connections.length === 2 && testConsole.connections[1].closed, 5_000)
			await advance(100)
			handler.request('variables', [])
			vi.advanceTimersByTime(REPLAN_DELAY_MS)
			expect(vi.getTimerCount()).toBe(0)
			await advance(10_000)
			expect(testConsole.connections).toHaveLength(2)
		})
	})

	describe('drops a packet', () => {
		it('with another report id', async () => {
			startHandler()
			await settle(declared)
			await testConsole.send(levels(-10), { id: METER_REPORT_ID + 1 })
			await advance(200)
			expect(emits).toEqual([])
		})

		it('shorter than the plan', async () => {
			startHandler()
			await settle(declared)
			await testConsole.send(levels(-10), { strips: 1 })
			await advance(200)
			expect(emits).toEqual([])
			expect(logger.debug).toHaveBeenCalled()
		})

		it('from another address than the configured host, warning once', async () => {
			const from = await otherLocalAddress()
			if (!from) return
			startHandler()
			await settle(declared)
			await testConsole.send(levels(-10), { from })
			await advance(200)
			await testConsole.send(levels(-10), { from })
			await advance(200)
			expect(emits).toEqual([])
			expect(logger.warn).toHaveBeenCalledOnce()
			expect(logger.warn.mock.calls[0][0]).toContain(from)
		})
	})

	it('accepts packets from the address the host name resolved to', async () => {
		startHandler({ host: 'localhost' })
		await settle(declared)
		await testConsole.send(levels(-10))
		await until(() => latest().ch1_meter_in_l === -10)
		expect(logger.warn).not.toHaveBeenCalled()
	})

	it('keeps one watchdog timer instead of re-creating it for every packet', async () => {
		await streaming()
		const clears = vi.spyOn(globalThis, 'clearTimeout')
		for (let i = 0; i < 20; i++) {
			await testConsole.send(levels(-20))
			await letTrafficThrough()
			await vi.advanceTimersByTimeAsync(20)
		}
		expect(clears).not.toHaveBeenCalled()
		clears.mockRestore()
	})

	describe('rate cap', () => {
		it('emits at most once per update interval, ending with the newest frame', async () => {
			startHandler()
			await settle(declared)
			for (let i = 0; i < 50; i++) {
				await testConsole.send(levels(-60 + i))
				await letTrafficThrough()
				await vi.advanceTimersByTimeAsync(20)
			}
			await advance(200)
			expect(emits.length).toBeGreaterThan(1)
			expect(emits.length).toBeLessThanOrEqual(11)
			expect(emits.at(-1)?.ch1_meter_in_l).toBe(-11)
		})

		it('emits the loudest level of each meter since the last update, so a peak between two updates shows', async () => {
			await streaming()
			const count = emits.length
			await testConsole.send([-3, ...levels(-40).slice(1)])
			await letTrafficThrough()
			await testConsole.send([-30, -6, ...levels(-40).slice(2)])
			await letTrafficThrough()
			await until(() => emits.length > count)
			expect(latest()).toMatchObject({ ch1_meter_in_l: -3, ch1_meter_in_r: -6, ch1_meter_out_l: -40 })
			await advance(200)
			await testConsole.send(levels(-30))
			await until(() => latest().ch1_meter_in_l === -30)
		})

		it('emits nothing when no value changed', async () => {
			await streaming()
			const count = emits.length
			await advance(200)
			await testConsole.send(levels(-20))
			await advance(200)
			expect(emits.length).toBe(count)
		})

		it('ignores a change smaller than 0.25 dB', async () => {
			await streaming()
			const count = emits.length
			await advance(200)
			await testConsole.send(levels(-20.2))
			await advance(200)
			expect(emits.length).toBe(count)
		})

		it('emits only the values that changed', async () => {
			await streaming()
			await advance(200)
			await testConsole.send([-10, ...levels(-20).slice(1)])
			await until(() => latest().ch1_meter_in_l === -10)
			expect(emits.at(-1)).toEqual({ ch1_meter_in_l: -10 })
		})
	})

	describe('lifecycle', () => {
		it('sets every meter to the floor once when the connection drops, then reconnects after 1 s', async () => {
			await streaming()
			const droppedAt = Date.now()
			testConsole.connections[0].socket.destroy()
			await until(() => latest().ch1_meter_in_l === -90)
			expect(Object.values(latest())).toEqual(levels(-90))
			await until(() => testConsole.connections.length === 2)
			expect(testConsole.connections[1].openedAt - droppedAt).toBeGreaterThanOrEqual(1_000)
			expect(testConsole.connections[1].openedAt - droppedAt).toBeLessThan(1_200)
			await until(declared)
			await testConsole.send(levels(-30))
			await until(() => latest().ch1_meter_in_l === -30)
		})

		it('warns once per outage and logs info when the stream recovers', async () => {
			await streaming()
			testConsole.refuse = true
			testConsole.connections[0].socket.destroy()
			await until(() => testConsole.connections.length === 4, 10_000)
			expect(logger.warn).toHaveBeenCalledOnce()
			expect(logger.warn.mock.calls[0][0]).toContain('stopped')
			testConsole.refuse = false
			await until(declared, 10_000)
			await testConsole.send(levels(-30))
			await until(() => latest().ch1_meter_in_l === -30)
			expect(logger.info).toHaveBeenCalledTimes(2)
		})

		it('retries with gaps of 1, 2, 4 s and so on, capped at 30 s', async () => {
			testConsole.refuse = true
			startHandler()
			// Coarse steps: 120 s of fake time in 10 ms steps outlasts the test timeout on a busy machine
			await until(() => testConsole.connections.length === 8, 120_000, 100)
			const gaps = testConsole.connections
				.slice(1)
				.map((c, i) => Math.round((c.openedAt - testConsole.connections[i].openedAt) / 1000))
			expect(gaps).toEqual([1, 2, 4, 8, 16, 30, 30])
		})

		it('starts over at 1 s after a packet came through', async () => {
			testConsole.refuse = true
			startHandler()
			await until(() => testConsole.connections.length === 4, 20_000)
			testConsole.refuse = false
			await until(declared, 20_000)
			await testConsole.send(levels(-20))
			await until(() => latest().ch1_meter_in_l === -20)
			const droppedAt = Date.now()
			testConsole.connections.at(-1)?.socket.destroy()
			await until(() => testConsole.connections.length === 6)
			expect(testConsole.connections[5].openedAt - droppedAt).toBeLessThan(1_200)
		})

		it('gives up on a stream that stops sending after 3 s and asks again on a new connection', async () => {
			startHandler()
			await settle(declared)
			// The packet arrives after this, so the watchdog cannot fire sooner than 3 s from here
			const silentAt = Date.now()
			await testConsole.send(levels(-20))
			await until(() => latest().ch1_meter_in_l === -20)
			await until(() => testConsole.connections[0].closed)
			expect(Date.now() - silentAt).toBeGreaterThanOrEqual(3_000)
			expect(Date.now() - silentAt).toBeLessThan(3_200)
			expect(latest().ch1_meter_in_l).toBe(-90)
			await until(() => testConsole.connections.length === 2)
			await until(declared)
			expect(testConsole.connections[1].bytes.toString('hex')).toContain('dfd3d457494e47dc')
		})

		it('times out a request that never gets a packet, sets the meters to the floor and warns it could not start', async () => {
			startHandler()
			await settle(declared)
			await advance(3_100)
			expect(testConsole.connections[0].closed).toBe(true)
			expect(latest()).toEqual(Object.fromEntries(plan.variableIds.map((id) => [id, -90])))
			expect(logger.warn).toHaveBeenCalledOnce()
			expect(logger.warn.mock.calls[0][0]).toContain('could not start')
		})

		it('retryNow skips the backoff wait', async () => {
			testConsole.refuse = true
			startHandler()
			// The console counts a connection when it accepts it; the handler only waits once it has seen the close
			await until(() => testConsole.connections.length === 4 && testConsole.connections[3].closed, 20_000)
			await advance(100)
			testConsole.refuse = false
			const before = Date.now()
			handler.retryNow()
			await until(() => testConsole.connections.length === 5)
			expect(Date.now() - before).toBeLessThan(100)
		})

		it('retryNow starts the backoff over at 1 s', async () => {
			testConsole.refuse = true
			startHandler()
			await until(() => testConsole.connections.length === 5 && testConsole.connections[4].closed, 20_000)
			await advance(100)
			handler.retryNow()
			await until(() => testConsole.connections.length === 6)
			const forcedAt = testConsole.connections[5].openedAt
			await until(() => testConsole.connections.length === 7, 20_000)
			expect(testConsole.connections[6].openedAt - forcedAt).toBeLessThan(1_200)
		})

		it('retryNow leaves a live stream alone', async () => {
			await streaming()
			handler.retryNow()
			await advance(500)
			expect(testConsole.connections).toHaveLength(1)
		})

		it('destroy closes the connection, leaves no timers and never reconnects', async () => {
			await streaming()
			handler.destroy()
			handler.destroy()
			expect(vi.getTimerCount()).toBe(0)
			await until(() => testConsole.connections[0].closed)
			await advance(5_000)
			expect(testConsole.connections).toHaveLength(1)
			expect(emits.at(-1)?.ch1_meter_in_l).toBe(-20)
		})

		it('destroy while waiting to retry leaves no timers', async () => {
			testConsole.refuse = true
			startHandler()
			await until(() => testConsole.connections.length === 2, 5_000)
			handler.destroy()
			expect(vi.getTimerCount()).toBe(0)
			await advance(5_000)
			expect(testConsole.connections).toHaveLength(2)
			expect(open()).toEqual([])
		})
	})

	describe('on a shared connection', () => {
		let link: TestLink

		function startShared(): void {
			handler = new MeterHandler({ host: '127.0.0.1', link, updateRate: 100 })
			handler.on('levels', (values: CompanionVariableValues) => emits.push(values))
			handler.request('variables', plan.strips)
			vi.advanceTimersByTime(REPLAN_DELAY_MS)
		}

		beforeEach(() => {
			link = new TestLink()
		})

		afterEach(() => {
			link.close()
		})

		it('declares its UDP port and requests the plan meters over it, back on channel 1 after each', async () => {
			link.connect(testConsole.port)
			await settle(() => link.remoteAddress !== undefined)
			startShared()
			await settle(declared)
			expect(testConsole.connections).toHaveLength(1)
			const hex = testConsole.connections[0].bytes.toString('hex')
			expect(hex).toMatch(/^dfd3d3[0-9a-f]+dfd1dfd3d457494e47dcab00ab01dedfd1$/)
			await testConsole.send(levels(-20))
			await until(() => latest().ch1_meter_in_l === -20)
		})

		async function sharedStreaming(): Promise<void> {
			link.connect(testConsole.port)
			await settle(() => link.remoteAddress !== undefined)
			startShared()
			await settle(declared)
			await testConsole.send(levels(-20))
			await until(() => latest().ch1_meter_in_l === -20)
		}

		it('asks for changed strips on the same connection, on a new UDP port', async () => {
			await sharedStreaming()
			const firstPort = testConsole.connections[0].udpPort
			handler.request('feedbacks', [{ kind: 'bus', index: 3 }])
			vi.advanceTimersByTime(REPLAN_DELAY_MS)
			await settle(() => declared() && testConsole.connections[0].udpPort !== firstPort)
			expect(testConsole.connections).toHaveLength(1)
			expect(testConsole.connections[0].closed).toBe(false)
			expect(testConsole.connections[0].bytes.toString('hex')).toMatch(/dfd3d457494e47dcab00ab01ad02dedfd1$/)
		})

		it('sets every meter to the floor when the connection drops and asks again as soon as it is back', async () => {
			await sharedStreaming()
			testConsole.connections[0].socket.destroy()
			await until(() => latest().ch1_meter_in_l === -90)
			expect(logger.warn).toHaveBeenCalledOnce()
			await advance(5_000)
			expect(testConsole.connections).toHaveLength(1)
			link.connect(testConsole.port)
			await settle(() => testConsole.connections.length === 2 && declared())
			await testConsole.send(levels(-30))
			await until(() => latest().ch1_meter_in_l === -30)
			expect(logger.warn).toHaveBeenCalledOnce()
		})

		it('waits for the connection to open before it asks', async () => {
			startShared()
			await advance(5_000)
			expect(testConsole.connections).toEqual([])
			expect(logger.warn).not.toHaveBeenCalled()
			link.connect(testConsole.port)
			await settle(declared)
			await testConsole.send(levels(-20))
			await until(() => latest().ch1_meter_in_l === -20)
		})

		it('leaves the connection open when the last request is withdrawn, and stops renewing', async () => {
			await sharedStreaming()
			handler.request('variables', [])
			vi.advanceTimersByTime(REPLAN_DELAY_MS)
			const sent = testConsole.connections[0].bytes.length
			await advance(10_000)
			expect(testConsole.connections[0].closed).toBe(false)
			expect(testConsole.connections[0].bytes.length).toBe(sent)
			expect(vi.getTimerCount()).toBe(0)
		})

		it('destroy leaves the connection open and stops listening to it', async () => {
			await sharedStreaming()
			handler.destroy()
			expect(link.listenerCount('connected') + link.listenerCount('disconnected')).toBe(0)
			await advance(1_000)
			expect(testConsole.connections[0].closed).toBe(false)
		})
	})
})

/** A local address other than 127.0.0.1 to send from, if the machine has one. */
async function otherLocalAddress(): Promise<string | undefined> {
	const external = Object.values(networkInterfaces())
		.flatMap((entries) => entries ?? [])
		.filter((entry) => entry.family === 'IPv4' && !entry.internal)
		.map((entry) => entry.address)
	for (const address of ['127.0.0.2', ...external]) {
		const udp = dgram.createSocket('udp4')
		const bound = await new Promise<boolean>((resolve) => {
			udp.once('error', () => resolve(false))
			udp.bind(0, address, () => resolve(true))
		})
		udp.close()
		if (bound) return address
	}
	return undefined
}
