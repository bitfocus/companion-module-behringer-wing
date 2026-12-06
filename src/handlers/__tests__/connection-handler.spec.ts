import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { OscMessage } from 'osc'
import { ConnectionHandler } from '../connection-handler.js'
import { FakeUDPPort, createLogger, oscMsg } from './helpers.js'

vi.mock('osc', async () => (await import('./helpers.js')).oscModuleMock)

describe('ConnectionHandler', () => {
	let connection: ConnectionHandler
	let port: FakeUDPPort

	const sentPaths = () => port.sent.map((m) => m.address)

	beforeEach(() => {
		vi.useFakeTimers()
		connection = new ConnectionHandler(createLogger())
		connection.open('0.0.0.0', 0, '192.168.1.20', 2223)
		port = FakeUDPPort.last()
	})

	afterEach(() => {
		connection.stopSubscription()
		connection.close()
		vi.clearAllTimers()
		vi.useRealTimers()
		FakeUDPPort.reset()
	})

	it('opens a port to the console with typed arguments', () => {
		expect(port.options).toMatchObject({
			localAddress: '0.0.0.0',
			localPort: 0,
			remoteAddress: '192.168.1.20',
			remotePort: 2223,
			metadata: true,
		})
		expect(port.open).toHaveBeenCalledOnce()
	})

	describe('sendCommand', () => {
		it.each([
			['an integer as int', 3, undefined, { type: 'i', value: 3 }],
			['a fraction as float', -3.5, undefined, { type: 'f', value: -3.5 }],
			['an integer as float when floats are preferred', 3, true, { type: 'f', value: 3 }],
			['a string as string', 'Kick', undefined, { type: 's', value: 'Kick' }],
		])('sends %s', async (_name, value, preferFloat, expected) => {
			await connection.sendCommand('/ch/1/fdr', value, preferFloat)
			expect(port.sent[0]).toEqual({ address: '/ch/1/fdr', args: expected })
		})

		it('sends a bare path for a query', async () => {
			await connection.sendCommand('/ch/1/fdr')
			expect(port.sent[0]).toEqual({ address: '/ch/1/fdr', args: [] })
		})

		it('follows every command with a query, so the console reports the new value', async () => {
			await connection.sendCommand('/ch/1/mute', 1)
			expect(port.sent).toEqual([
				{ address: '/ch/1/mute', args: { type: 'i', value: 1 } },
				{ address: '/ch/1/mute', args: [] },
			])
		})
	})

	it('emits incoming messages', () => {
		const received: OscMessage[] = []
		connection.on('message', (msg: OscMessage) => received.push(msg))
		port.emit('message', oscMsg('/ch/1/fdr', -6))
		expect(received).toEqual([oscMsg('/ch/1/fdr', -6)])
	})

	describe('subscription', () => {
		it('subscribes immediately and renews every 9 seconds by default', async () => {
			connection.startSubscription()
			expect(sentPaths()).toEqual(['/*S', '/*S'])

			await vi.advanceTimersByTimeAsync(8999)
			expect(sentPaths()).toHaveLength(2)
			await vi.advanceTimersByTimeAsync(1)
			expect(sentPaths()).toHaveLength(4)
		})

		it('renews at the configured interval', async () => {
			connection.setSubscriptionInterval(3000)
			connection.startSubscription()
			port.sent.length = 0

			await vi.advanceTimersByTimeAsync(9000)
			expect(sentPaths().filter((p) => p === '/*S')).toHaveLength(6)
		})

		it('stops renewing after stopSubscription and after the port closes', async () => {
			connection.startSubscription()
			connection.stopSubscription()
			port.sent.length = 0
			await vi.advanceTimersByTimeAsync(30000)
			expect(port.sent).toEqual([])

			connection.startSubscription()
			port.emit('close')
			port.sent.length = 0
			await vi.advanceTimersByTimeAsync(30000)
			expect(port.sent).toEqual([])
		})

		it('stops renewing on close, even when the port reports no close', async () => {
			connection.startSubscription()
			connection.close()
			port.sent.length = 0
			await vi.advanceTimersByTimeAsync(30000)
			expect(port.sent).toEqual([])
		})
	})

	describe('liveness', () => {
		let events: string[]

		beforeEach(() => {
			events = []
			connection.on('ready', () => events.push('ready'))
			connection.on('alive', (recovered: boolean) => events.push(recovered ? 'recovered' : 'alive'))
			connection.on('timeout', () => events.push('timeout'))
			port.emit('ready')
		})

		it('probes the console on ready and every 2 seconds', async () => {
			expect(events).toEqual(['ready'])
			expect(port.sent).toEqual([{ address: '/?', args: [] }])

			await vi.advanceTimersByTimeAsync(4000)
			expect(sentPaths()).toEqual(['/?', '/?', '/?'])
		})

		it('reports alive on the first answer only', () => {
			port.emit('message', oscMsg('/?', 'WING'))
			port.emit('message', oscMsg('/ch/1/fdr', 0))
			expect(events).toEqual(['ready', 'alive'])
		})

		it('times out after 5 seconds without an answer, once', async () => {
			await vi.advanceTimersByTimeAsync(4999)
			expect(events).toEqual(['ready'])
			await vi.advanceTimersByTimeAsync(1)
			expect(events).toEqual(['ready', 'timeout'])

			await vi.advanceTimersByTimeAsync(20000)
			expect(events).toEqual(['ready', 'timeout'])
		})

		it('stays alive while answers keep arriving', async () => {
			for (let t = 0; t < 20000; t += 2000) {
				port.emit('message', oscMsg('/?', 'WING'))
				await vi.advanceTimersByTimeAsync(2000)
			}
			expect(events).toEqual(['ready', 'alive'])
		})

		it('reports a recovery when the console answers after a timeout', async () => {
			await vi.advanceTimersByTimeAsync(5000)
			port.emit('message', oscMsg('/?', 'WING'))
			expect(events).toEqual(['ready', 'timeout', 'recovered'])
		})

		it('stops probing when closed', async () => {
			connection.close()
			port.sent.length = 0
			await vi.advanceTimersByTimeAsync(10000)
			expect(port.sent).toEqual([])
			expect(events).toEqual(['ready'])
			expect(port.close).toHaveBeenCalled()
		})
	})
})
