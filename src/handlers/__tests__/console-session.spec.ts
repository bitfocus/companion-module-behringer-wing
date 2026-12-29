import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ConsoleSession, openUdpPort, type SessionConfig, type SessionStatus } from '../console-session.js'
import { FeedbackId } from '../../feedbacks/utils.js'
import { getDeskModel } from '../../models/index.js'
import { FakeUDPPort, oscMsg } from './helpers.js'
import { captureLogs } from '../../__tests__/log-capture.js'

vi.mock('osc', async () => (await import('./helpers.js')).oscModuleMock)

const logs = captureLogs()

describe('ConsoleSession', () => {
	let port: FakeUDPPort
	let session: ConsoleSession
	let statuses: SessionStatus[]
	let requested: string[]
	let batches: string[][]
	let checks: FeedbackId[][]
	let refetches: number
	let removals: string[][]

	const sentPaths = () => port.sent.map((m) => m.address)
	const answer = () => port.emit('message', oscMsg('/?', 'WING,192.168.1.20,Wing,wing-compact,S1,3.1'))

	function start(config: SessionConfig = { prefetchVariablesOnStartup: false }): ConsoleSession {
		session = new ConsoleSession({
			model: getDeskModel(),
			config,
			openPort: (remoteAddress, remotePort) => new FakeUDPPort({ remoteAddress, remotePort }),
			hooks: {
				status: (status) => statuses.push(status),
				messages: (batch) => batches.push([...batch].map((m) => m.address)),
				refetch: () => refetches++,
				removed: (paths) => removals.push([...paths]),
			},
			osc: {
				read: async (path) => {
					requested.push(path)
					return true
				},
			},
			recheck: (...ids) => checks.push(ids),
		})
		session.feedbackPaths.add('/ch/1/mute', 'fb-a', FeedbackId.Mute)
		session.feedbackPaths.addPoll('/$ctl/lib/$scenes')
		session.open('192.168.1.20', 2223)
		port = FakeUDPPort.last()
		return session
	}

	beforeEach(() => {
		vi.useFakeTimers()
		statuses = []
		requested = []
		batches = []
		checks = []
		refetches = 0
		removals = []
	})

	afterEach(() => {
		session.close()
		vi.clearAllTimers()
		vi.useRealTimers()
		FakeUDPPort.reset()
	})

	describe('when the port is ready', () => {
		beforeEach(() => {
			start()
			port.emit('ready')
		})

		it('reports connecting until the console answers, then ok', () => {
			expect(statuses).toEqual([{ state: 'connecting' }])
			answer()
			expect(statuses).toEqual([{ state: 'connecting' }, { state: 'ok' }])
		})

		it('takes the Subscription, probes the console and asks for the names', () => {
			expect(sentPaths()).toEqual(expect.arrayContaining(['/*S', '/?', '/ch/1/$name', '/dca/1/name']))
		})

		it('requests the paths the placed feedbacks and actions need', () => {
			expect(requested).toEqual(['/ch/1/mute', '/$ctl/lib/$scenes'])
			expect(refetches).toBe(1)
		})

		it('renews the Subscription every 9 seconds by default', async () => {
			port.sent.length = 0
			await vi.advanceTimersByTimeAsync(9000)
			expect(sentPaths().filter((p) => p === '/*S')).toHaveLength(1)
		})

		it('reports no answer after 5 seconds of silence, once', async () => {
			answer()
			await vi.advanceTimersByTimeAsync(20000)
			expect(statuses).toEqual([{ state: 'connecting' }, { state: 'ok' }, { state: 'no-answer' }])
		})

		it('requests the needed paths again and renews the Subscription when the console answers after silence', async () => {
			answer()
			await vi.advanceTimersByTimeAsync(5000)
			requested = []
			port.sent.length = 0

			answer()

			expect(statuses.at(-1)).toEqual({ state: 'ok' })
			expect(requested).toEqual(['/ch/1/mute', '/$ctl/lib/$scenes'])
			expect(refetches).toBe(2)
			expect(sentPaths()).toEqual(expect.arrayContaining(['/*S', '/ch/1/$name']))
		})

		it('does not refetch on answers while the console keeps answering', async () => {
			answer()
			await vi.advanceTimersByTimeAsync(3000)
			answer()
			expect(refetches).toBe(1)
		})

		it('reports a port error as failed', () => {
			port.emit('error', new Error('EHOSTUNREACH'))
			expect(statuses.at(-1)).toEqual({ state: 'failed', message: 'EHOSTUNREACH' })
		})

		it('reports a port that closes on its own as closed and stops sending', async () => {
			port.emit('close')
			port.sent.length = 0
			await vi.advanceTimersByTimeAsync(30000)
			expect(statuses.at(-1)).toEqual({ state: 'closed' })
			expect(port.sent).toEqual([])
		})
	})

	it('renews the Subscription at the configured interval', async () => {
		start({ subscriptionInterval: 3000 })
		port.emit('ready')
		port.sent.length = 0
		await vi.advanceTimersByTimeAsync(9000)
		expect(sentPaths().filter((p) => p === '/*S')).toHaveLength(3)
	})

	it('prefetches the variables on ready when enabled, and stops the prefetch on close', async () => {
		start({
			prefetchVariablesOnStartup: true,
			startupVariableRequestChunkSize: 10,
			startupVariableRequestChunkWait: 100,
		})
		port.emit('ready')
		await vi.advanceTimersByTimeAsync(100)
		expect(sentPaths()).toContain('/ch/1/fdr')

		session.close()
		const sent = port.sent.length
		await vi.advanceTimersByTimeAsync(100000)
		expect(port.sent).toHaveLength(sent)
	})

	describe('once closed', () => {
		beforeEach(() => {
			start()
			port.emit('ready')
			answer()
			session.close()
			statuses = []
			port.sent.length = 0
		})

		it('closes the port and sends nothing more', async () => {
			session.set('/ch/1/mute', 1)
			session.get('/ch/1/mute')
			await vi.advanceTimersByTimeAsync(30000)
			expect(port.close).toHaveBeenCalled()
			expect(port.sent).toEqual([])
		})

		it('ignores a late close, error, ready or message from its port', async () => {
			port.emit('close')
			port.emit('error', new Error('late'))
			port.emit('ready')
			port.emit('message', oscMsg('/ch/1/mute', 1))
			await vi.advanceTimersByTimeAsync(1000)
			expect(statuses).toEqual([])
			expect(batches).toEqual([])
			expect(checks).toEqual([])
		})
	})

	it('sends nothing before it is opened', async () => {
		session = new ConsoleSession({
			model: getDeskModel(),
			config: {},
			hooks: {
				status: () => {},
				messages: () => {},
				refetch: () => {},
				removed: () => {},
			},
			osc: { read: async () => true },
			recheck: () => {},
		})
		session.set('/ch/1/mute', 1)
		session.get('/ch/1/mute')
		expect(FakeUDPPort.instances).toEqual([])
	})

	describe('set and get', () => {
		beforeEach(() => start())

		it.each([
			['an integer as int', 3, undefined, { type: 'i', value: 3 }],
			['a fraction as float', -3.5, undefined, { type: 'f', value: -3.5 }],
			['an integer as float when floats are preferred', 3, { float: true }, { type: 'f', value: 3 }],
			['a string as string', 'Kick', undefined, { type: 's', value: 'Kick' }],
		])('sends %s', (_name, value, opts, expected) => {
			session.set('/ch/1/fdr', value, opts)
			expect(port.sent[0]).toEqual({ address: '/ch/1/fdr', args: expected })
		})

		it('asks for the monitor level where the console reports it', () => {
			session.set('/cfg/mon/2/lvl', -20, { float: true })
			expect(port.sent).toEqual([
				{ address: '/cfg/mon/2/lvl', args: { type: 'f', value: -20 } },
				{ address: '/cfg/mon/2/$lvl', args: [] },
			])
		})

		it('sends a query once', () => {
			session.get('/ch/1/mute')
			expect(port.sent).toEqual([{ address: '/ch/1/mute', args: [] }])
		})

		it('follows a set with a query, so the console reports the new value', () => {
			session.set('/ch/1/mute', 1)
			expect(port.sent).toEqual([
				{ address: '/ch/1/mute', args: { type: 'i', value: 1 } },
				{ address: '/ch/1/mute', args: [] },
			])
		})

		it.each(['?', '*'] as const)('sends a node request with %s once, with no query after it', (node) => {
			session.get('/$ctl/lib', { node })
			expect(port.sent).toEqual([{ address: '/$ctl/lib', args: { type: 's', value: node } }])
		})

		it('logs a set and a get, but not a quiet get', () => {
			session.set('/ch/1/mute', 1)
			session.get('/ch/1/fdr')
			session.get('/ch/2/fdr', { quiet: true })
			expect(logs.debug.mock.calls.map(([message]) => message)).toEqual([
				'Sending OSC command: /ch/1/mute 1',
				'Sending OSC command: /ch/1/fdr',
			])
		})

		it('logs a send that fails instead of throwing', () => {
			port.send.mockImplementationOnce(() => {
				throw new Error('Not running')
			})
			expect(() => session.set('/ch/1/mute', 1)).not.toThrow()
			expect(port.sent).toEqual([])
			expect(logs.warn).toHaveBeenCalledWith('Sending /ch/1/mute failed: Not running')
		})
	})

	describe('incoming messages', () => {
		const receive = (...paths: string[]) => paths.forEach((p) => port.emit('message', oscMsg(p, 1)))
		const checked = () => checks.filter((c) => c.length > 0)

		beforeEach(() => {
			start()
			port.emit('ready')
			session.feedbackPaths.add('/ch/1/mute', 'fb-b', FeedbackId.Mute)
			session.feedbackPaths.add('/ch/1/$solo', 'fb-c', FeedbackId.Solo)
		})

		it('hands them on in batches, then checks the subscribed feedback types without duplicates', async () => {
			receive('/ch/1/mute', '/ch/2/mute')
			expect(batches).toEqual([])
			await vi.advanceTimersByTimeAsync(20)
			expect(batches).toEqual([['/ch/1/mute', '/ch/2/mute']])
			expect(checked()).toEqual([[FeedbackId.Mute]])
		})

		it('collects feedback changes arriving within 100 ms into one check', async () => {
			receive('/ch/1/mute')
			await vi.advanceTimersByTimeAsync(50)
			receive('/ch/1/$solo', '/ch/1/mute')
			await vi.advanceTimersByTimeAsync(200)
			expect(checked()).toEqual([[FeedbackId.Mute], [FeedbackId.Solo, FeedbackId.Mute]])
		})

		it('keeps checking at least every 500 ms during continuous traffic', async () => {
			for (let t = 0; t < 1000; t += 50) {
				receive('/ch/1/$solo')
				await vi.advanceTimersByTimeAsync(50)
			}
			expect(checked().length).toBeGreaterThanOrEqual(3)
		})

		it('stops checking a feedback once it is unsubscribed', async () => {
			session.feedbackPaths.remove('/ch/1/$solo', 'fb-c')
			receive('/ch/1/$solo')
			await vi.advanceTimersByTimeAsync(1000)
			expect(checked()).toEqual([])
		})

		it('hands on and checks nothing still waiting once closed', async () => {
			receive('/ch/1/mute')
			await vi.advanceTimersByTimeAsync(20)
			receive('/ch/1/mute')
			await vi.advanceTimersByTimeAsync(20)
			batches = []
			checks = []
			receive('/ch/1/mute')
			session.close()
			await vi.advanceTimersByTimeAsync(3000)
			expect(batches).toEqual([])
			expect(checked()).toEqual([])
		})
	})

	describe('with the native protocol', () => {
		beforeEach(() => {
			start({ prefetchVariablesOnStartup: true, protocol: 'native' })
			port.emit('ready')
		})

		it('lists the library on ready, and otherwise reads nothing, neither subscribes, prefetches nor asks for names', async () => {
			await vi.advanceTimersByTimeAsync(10_000)
			expect(requested).toEqual([])
			expect(new Set(sentPaths())).toEqual(new Set(['/?', '/$ctl/lib']))
		})

		it('hands every set and plain get to the port, but no node request', () => {
			port.sent.length = 0
			session.set('/ch/2/pan', 10)
			session.set('/ch/2/$mute', 1)
			session.get('/ch/2/$solo')
			session.get('/ch/2/mute', { node: '?' })
			expect(sentPaths()).toEqual(['/ch/2/pan', '/ch/2/$mute', '/ch/2/$solo'])
		})

		it('counts any traffic from the console as an answer, so a probe queued behind a walk cannot time out', async () => {
			port.emit('heard')
			for (let second = 0; second < 20; second++) {
				await vi.advanceTimersByTimeAsync(1000)
				port.emit('heard')
			}
			expect(statuses).toEqual([{ state: 'connecting' }, { state: 'ok' }])
		})

		it('hands on the paths that left the Node Map and checks their feedbacks', async () => {
			port.emit('removed', ['/ch/1/mute', '/ch/1/dyn/thr'])
			await vi.advanceTimersByTimeAsync(600)
			expect(removals).toEqual([['/ch/1/mute', '/ch/1/dyn/thr']])
			expect(checks.flat()).toEqual([FeedbackId.Mute])
		})

		it('sends a set without reading it back', () => {
			port.sent.length = 0
			session.set('/ch/2/mute', 1)
			session.set('/mtx/8/fdr', -6, { float: true })
			expect(sentPaths()).toEqual(['/ch/2/mute', '/mtx/8/fdr'])
		})
	})
})

it('opens a UDP port to the console with typed arguments', () => {
	openUdpPort('192.168.1.20', 2223)
	expect(FakeUDPPort.last().options).toMatchObject({
		localAddress: '0.0.0.0',
		localPort: 0,
		remoteAddress: '192.168.1.20',
		remotePort: 2223,
		metadata: true,
	})
	expect(FakeUDPPort.last().open).toHaveBeenCalledOnce()
})
