import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { captureLogs } from '../../__tests__/log-capture.js'
import { SCENE_RELIST_WAIT, STATE_REGET_INTERVAL, StateHandler } from '../state-handler.js'
import { getDeskModel } from '../../models/index.js'
import { oscMsg } from './helpers.js'

const logs = captureLogs()

describe('StateHandler', () => {
	let handler: StateHandler
	let requests: [string, string | undefined][]
	let failed: string[]
	let updates: number

	const receive = (...msgs: ReturnType<typeof oscMsg>[]) => handler.processMessage(new Set(msgs))

	beforeEach(() => {
		vi.useFakeTimers()
		requests = []
		handler = new StateHandler(getDeskModel(), { get: (path, opts) => requests.push([path, opts?.node]) })
		failed = []
		updates = 0
		handler.on('request-failed', (path: string) => failed.push(path))
		handler.on('update', () => updates++)
	})

	afterEach(() => {
		vi.clearAllTimers()
		vi.useRealTimers()
	})

	describe('processMessage', () => {
		it('stores every incoming value under its path', () => {
			receive(oscMsg('/ch/1/fdr', -3.5), oscMsg('/ch/1/mute', 1), oscMsg('/ch/1/$name', 'Kick'))

			expect(handler.state?.get('/ch/1/fdr')).toEqual([{ type: 'f', value: -3.5 }])
			expect(handler.state?.get('/ch/1/mute')).toEqual([{ type: 'i', value: 1 }])
			expect(handler.state?.get('/ch/1/$name')).toEqual([{ type: 's', value: 'Kick' }])
		})

		it('stores -oo as -140 dB', () => {
			receive(oscMsg('/ch/1/fdr', '-oo'))
			expect(handler.state?.get('/ch/1/fdr')).toEqual([{ type: 'f', value: -140 }])
		})

		it('keeps the latest value when a path arrives twice', () => {
			receive(oscMsg('/ch/1/fdr', -10), oscMsg('/ch/1/fdr', 2.5))
			expect(handler.state?.get('/ch/1/fdr')).toEqual([{ type: 'f', value: 2.5 }])
		})
	})

	describe('scene list', () => {
		const sceneList = (names: string) => oscMsg('/$ctl/lib', `$scenes list [${names}]`)

		it('parses the scene list into choices and a 1-based name map', () => {
			receive(sceneList('Intro, Verse 1 ,Outro'))

			expect(handler.state?.namedChoices.scenes).toEqual([
				{ id: 'Intro', label: 'Intro' },
				{ id: 'Verse 1', label: 'Verse 1' },
				{ id: 'Outro', label: 'Outro' },
			])
			expect([...handler.state!.sceneNameToIdMap]).toEqual([
				['Intro', 1],
				['Verse 1', 2],
				['Outro', 3],
			])
		})

		it('requests a Companion update when the scene list changes, once per change', async () => {
			receive(sceneList('A,B'))
			await vi.advanceTimersByTimeAsync(250)
			expect(updates).toBe(1)

			receive(sceneList('A,B'))
			await vi.advanceTimersByTimeAsync(250)
			expect(updates).toBe(1)

			receive(sceneList('A,B,C'))
			await vi.advanceTimersByTimeAsync(250)
			expect(updates).toBe(2)
		})

		it('lists the library once after a run of scene name events, and fills the choices from the reply', async () => {
			receive(sceneList('A,B'))
			for (let i = 0; i < 20; i++) {
				receive(oscMsg('/$ctl/lib/$scenes', 'A'))
				await vi.advanceTimersByTimeAsync(20)
			}
			await vi.advanceTimersByTimeAsync(SCENE_RELIST_WAIT)
			receive(sceneList('B,A'))
			await vi.advanceTimersByTimeAsync(1000)

			expect(requests).toEqual([['/$ctl/lib', '?']])
			expect(failed).toEqual([])
			expect(handler.state?.namedChoices.scenes.map((choice) => choice.id)).toEqual(['B', 'A'])
		})

		it('does not list the library for the reply to its own read of the scene names', async () => {
			void handler.read('/$ctl/lib/$scenes')
			await vi.advanceTimersByTimeAsync(0)
			receive(oscMsg('/$ctl/lib/$scenes', 'A'))
			await vi.advanceTimersByTimeAsync(1000)

			expect(requests).toEqual([['/$ctl/lib/$scenes', undefined]])
		})

		it('ignores library messages without a scene list', async () => {
			receive(oscMsg('/$ctl/lib/$actshow', 'shows/Gig.show'))
			await vi.advanceTimersByTimeAsync(250)

			expect(handler.state?.namedChoices.scenes).toEqual([])
			expect(updates).toBe(0)
		})
	})

	describe('requests', () => {
		it('sends a node listing with its query', async () => {
			handler.list('/$ctl/lib')
			await vi.advanceTimersByTimeAsync(0)
			expect(requests).toEqual([['/$ctl/lib', '?']])
		})

		it('requests a path only once while the request is in flight', async () => {
			void handler.read('/ch/1/fdr')
			void handler.read('/ch/1/fdr')
			void handler.read('/ch/2/fdr')
			await vi.advanceTimersByTimeAsync(0)

			expect(requests).toEqual([
				['/ch/1/fdr', undefined],
				['/ch/2/fdr', undefined],
			])
		})

		it('settles the request when the reply arrives, without a failure', async () => {
			void handler.read('/ch/1/fdr')
			await vi.advanceTimersByTimeAsync(50)
			receive(oscMsg('/ch/1/fdr', -5))
			await vi.advanceTimersByTimeAsync(1000)

			expect(failed).toEqual([])
			void handler.read('/ch/1/fdr')
			await vi.advanceTimersByTimeAsync(0)
			expect(requests.map(([path]) => path)).toEqual(['/ch/1/fdr', '/ch/1/fdr'])
		})

		it('reports a request as failed after the timeout and allows a retry', async () => {
			void handler.read('/ch/1/fdr')
			await vi.advanceTimersByTimeAsync(199)
			expect(failed).toEqual([])

			await vi.advanceTimersByTimeAsync(1)
			expect(failed).toEqual(['/ch/1/fdr'])
			expect(logs.warn).toHaveBeenCalledOnce()

			void handler.read('/ch/1/fdr')
			await vi.advanceTimersByTimeAsync(0)
			expect(requests).toHaveLength(2)
		})

		it('uses the configured request timeout', async () => {
			handler.setTimeout(1000)
			void handler.read('/ch/1/fdr')
			await vi.advanceTimersByTimeAsync(999)
			expect(failed).toEqual([])

			await vi.advanceTimersByTimeAsync(1)
			expect(failed).toEqual(['/ch/1/fdr'])
		})

		it('clearState settles the requests in flight without a failure and allows a new request', async () => {
			void handler.read('/ch/1/fdr')
			await vi.advanceTimersByTimeAsync(50)

			handler.clearState()
			await vi.advanceTimersByTimeAsync(1000)
			expect(failed).toEqual([])
			expect(logs.warn).not.toHaveBeenCalled()

			void handler.read('/ch/1/fdr')
			await vi.advanceTimersByTimeAsync(0)
			expect(requests).toHaveLength(2)
		})

		it('clearState drops the queued requests', async () => {
			const queued = Array.from({ length: 150 }, (_, i) => `/ch/${i + 1}/fdr`)
			queued.forEach((path) => void handler.read(path))
			await vi.advanceTimersByTimeAsync(0)
			const sentBeforeClear = requests.length

			handler.clearState()
			await vi.advanceTimersByTimeAsync(1000)

			expect(sentBeforeClear).toBeLessThan(queued.length)
			expect(requests).toHaveLength(sentBeforeClear)
			expect(failed).toEqual([])
		})
	})

	describe('read', () => {
		it('sends a Get and resolves true once the reply is stored', async () => {
			const answered = handler.read('/ch/1/fdr')
			await vi.advanceTimersByTimeAsync(50)
			expect(requests).toEqual([['/ch/1/fdr', undefined]])

			receive(oscMsg('/ch/1/fdr', -5))
			await expect(answered).resolves.toBe(true)
			expect(handler.state?.get('/ch/1/fdr')).toEqual([{ type: 'i', value: -5 }])
		})

		it('resolves false after the request timeout and reports the request as failed', async () => {
			const answered = handler.read('/ch/1/fdr')
			await vi.advanceTimersByTimeAsync(200)

			await expect(answered).resolves.toBe(false)
			expect(failed).toEqual(['/ch/1/fdr'])
		})

		it('waits for a request already in flight instead of sending a second Get', async () => {
			void handler.read('/ch/1/fdr')
			await vi.advanceTimersByTimeAsync(50)
			const answered = handler.read('/ch/1/fdr')
			await vi.advanceTimersByTimeAsync(50)

			receive(oscMsg('/ch/1/fdr', -5))
			await expect(answered).resolves.toBe(true)
			expect(requests).toHaveLength(1)
		})

		it('resolves false when the request already in flight times out', async () => {
			void handler.read('/ch/1/fdr')
			await vi.advanceTimersByTimeAsync(100)
			const answered = handler.read('/ch/1/fdr')
			await vi.advanceTimersByTimeAsync(100)

			await expect(answered).resolves.toBe(false)
			expect(failed).toEqual(['/ch/1/fdr'])
		})

		it('resolves false when clearState drops the request before it is sent', async () => {
			Array.from({ length: 150 }, (_, i) => void handler.read(`/ch/${i + 1}/fdr`))
			const answered = handler.read('/bus/1/fdr')
			await vi.advanceTimersByTimeAsync(0)

			handler.clearState()
			await expect(answered).resolves.toBe(false)
			expect(requests.map(([path]) => path)).not.toContain('/bus/1/fdr')
		})
	})

	describe('effective-value events', () => {
		const requested = () => requests.map(([path]) => path)

		it('gets the plain mute when only $mute arrives, as after another client Sets it', async () => {
			receive(oscMsg('/ch/1/$mute', 1))
			await vi.advanceTimersByTimeAsync(0)
			expect(requested()).toEqual(['/ch/1/mute'])
		})

		it('gets nothing when the plain value arrives in the same batch, as after a change at the console', async () => {
			receive(oscMsg('/ch/1/fdr', -3), oscMsg('/ch/1/$fdr', -3), oscMsg('/bus/2/$mute', 0), oscMsg('/bus/2/mute', 0))
			await vi.advanceTimersByTimeAsync(1000)
			expect(requested()).toEqual([])
		})

		it('gets the plain value when an older reply for it came earlier in the batch', async () => {
			receive(oscMsg('/ch/1/mute', 0), oscMsg('/ch/2/fdr', 0), oscMsg('/ch/1/$mute', 1))
			await vi.advanceTimersByTimeAsync(0)
			expect(requested()).toEqual(['/ch/1/mute'])
		})

		it.each(['/ch/40/$fdr', '/aux/8/$fdr', '/bus/16/$mute', '/mtx/8/$mute', '/main/4/$fdr'])(
			'gets the plain twin of %s',
			async (address) => {
				receive(oscMsg(address, 0))
				await vi.advanceTimersByTimeAsync(0)
				expect(requested()).toEqual([address.replace('$', '')])
			},
		)

		it('gets nothing when the connection reports every plain change itself, as the native protocol does', async () => {
			handler = new StateHandler(getDeskModel(), {
				get: (path, opts) => requests.push([path, opts?.node]),
				reportsPlainChanges: true,
			})
			receive(oscMsg('/ch/1/$mute', 1), oscMsg('/ch/2/$fdr', -6))
			await vi.advanceTimersByTimeAsync(1000)
			expect(requested()).toEqual([])
		})

		it('gets nothing for other $ values', async () => {
			receive(oscMsg('/ch/1/$name', 'Kick'), oscMsg('/ch/1/$col', 3), oscMsg('/ch/1/in/set/$g', 10))
			await vi.advanceTimersByTimeAsync(1000)
			expect(requested()).toEqual([])
		})

		it('bounds the Gets during a burst of $fdr events and gets once more after it', async () => {
			// A DCA move: the console sends $fdr for every member strip every 10 ms
			for (let t = 0; t < 2000; t += 10) {
				if (t > 0) await vi.advanceTimersByTimeAsync(10)
				receive(oscMsg('/ch/1/$fdr', -t / 100), oscMsg('/ch/2/$fdr', -t / 100))
			}
			await vi.advanceTimersByTimeAsync(0)
			const duringBurst = requested().filter((path) => path === '/ch/1/fdr').length
			expect(duringBurst).toBe(2000 / STATE_REGET_INTERVAL)

			await vi.advanceTimersByTimeAsync(STATE_REGET_INTERVAL)
			const afterBurst = requested().filter((path) => path === '/ch/1/fdr').length
			expect(afterBurst).toBe(duringBurst + 1)
			expect(requested().filter((path) => path === '/ch/2/fdr')).toHaveLength(afterBurst)

			await vi.advanceTimersByTimeAsync(5 * STATE_REGET_INTERVAL)
			expect(requested().filter((path) => path === '/ch/1/fdr')).toHaveLength(afterBurst)
		})

		it('drops the trailing Get when the plain value arrives meanwhile', async () => {
			receive(oscMsg('/ch/1/$mute', 1))
			await vi.advanceTimersByTimeAsync(10)
			receive(oscMsg('/ch/1/$mute', 0))
			await vi.advanceTimersByTimeAsync(10)
			receive(oscMsg('/ch/1/mute', 0))
			await vi.advanceTimersByTimeAsync(5 * STATE_REGET_INTERVAL)
			expect(requested()).toEqual(['/ch/1/mute'])
		})

		it('gets again at once for a change after the interval has passed', async () => {
			receive(oscMsg('/ch/1/$mute', 1))
			await vi.advanceTimersByTimeAsync(STATE_REGET_INTERVAL)
			receive(oscMsg('/ch/1/$mute', 0))
			await vi.advanceTimersByTimeAsync(0)
			expect(requested()).toEqual(['/ch/1/mute', '/ch/1/mute'])
		})

		it('clearState cancels a pending trailing Get', async () => {
			receive(oscMsg('/ch/1/$mute', 1))
			receive(oscMsg('/ch/1/$mute', 0))
			await vi.advanceTimersByTimeAsync(0)
			handler.clearState()
			await vi.advanceTimersByTimeAsync(5 * STATE_REGET_INTERVAL)
			expect(requested()).toEqual(['/ch/1/mute'])
		})
	})

	describe('requestUpdate', () => {
		it('emits a single update 200 ms after a burst of requests', async () => {
			handler.requestUpdate()
			await vi.advanceTimersByTimeAsync(100)
			handler.requestUpdate()
			handler.requestUpdate()
			await vi.advanceTimersByTimeAsync(199)
			expect(updates).toBe(0)

			await vi.advanceTimersByTimeAsync(1)
			expect(updates).toBe(1)
		})

		it('emits at least every 2 seconds while requests keep coming', async () => {
			for (let t = 0; t < 2000; t += 100) {
				handler.requestUpdate()
				await vi.advanceTimersByTimeAsync(100)
			}
			expect(updates).toBe(1)
		})

		it('refreshes the strip names before emitting the update', async () => {
			receive(oscMsg('/ch/1/$name', 'Kick'))
			handler.requestUpdate()
			expect(handler.state?.namedChoices.channels[0]).toEqual({ id: '/ch/1', label: 'Channel 1' })

			await vi.advanceTimersByTimeAsync(200)
			expect(handler.state?.namedChoices.channels[0]).toEqual({ id: '/ch/1', label: 'CH1 - Kick' })
		})
	})

	it('clearState drops all stored values', () => {
		receive(oscMsg('/ch/1/fdr', -3))
		handler.clearState()
		expect(handler.state?.get('/ch/1/fdr')).toBeUndefined()
	})
})
