import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { StateHandler } from '../state-handler.js'
import { getDeskModel } from '../../models/index.js'
import { createLogger, oscMsg, type FakeLogger } from './helpers.js'

describe('StateHandler', () => {
	let handler: StateHandler
	let logger: FakeLogger
	let requests: [string, string | number | undefined][]
	let failed: string[]
	let updates: number

	const receive = (...msgs: ReturnType<typeof oscMsg>[]) => handler.processMessage(new Set(msgs))

	beforeEach(() => {
		vi.useFakeTimers()
		logger = createLogger()
		handler = new StateHandler(getDeskModel(), logger)
		requests = []
		failed = []
		updates = 0
		handler.on('request', (path: string, arg?: string | number) => requests.push([path, arg]))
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

		it('ignores library messages without a scene list', async () => {
			receive(oscMsg('/$ctl/lib/$actshow', 'shows/Gig.show'))
			await vi.advanceTimersByTimeAsync(250)

			expect(handler.state?.namedChoices.scenes).toEqual([])
			expect(updates).toBe(0)
		})
	})

	describe('ensureLoaded', () => {
		it('emits a request with the path and argument', async () => {
			handler.ensureLoaded('/$ctl/lib', '?')
			await vi.advanceTimersByTimeAsync(0)
			expect(requests).toEqual([['/$ctl/lib', '?']])
		})

		it('requests a path only once while the request is in flight', async () => {
			handler.ensureLoaded('/ch/1/fdr')
			handler.ensureLoaded('/ch/1/fdr')
			handler.ensureLoaded('/ch/2/fdr')
			await vi.advanceTimersByTimeAsync(0)

			expect(requests).toEqual([
				['/ch/1/fdr', undefined],
				['/ch/2/fdr', undefined],
			])
		})

		it('settles the request when the reply arrives, without a failure', async () => {
			handler.ensureLoaded('/ch/1/fdr')
			await vi.advanceTimersByTimeAsync(50)
			receive(oscMsg('/ch/1/fdr', -5))
			await vi.advanceTimersByTimeAsync(1000)

			expect(failed).toEqual([])
			handler.ensureLoaded('/ch/1/fdr')
			await vi.advanceTimersByTimeAsync(0)
			expect(requests.map(([path]) => path)).toEqual(['/ch/1/fdr', '/ch/1/fdr'])
		})

		it('reports a request as failed after the timeout and allows a retry', async () => {
			handler.ensureLoaded('/ch/1/fdr')
			await vi.advanceTimersByTimeAsync(199)
			expect(failed).toEqual([])

			await vi.advanceTimersByTimeAsync(1)
			expect(failed).toEqual(['/ch/1/fdr'])
			expect(logger.warn).toHaveBeenCalledOnce()

			handler.ensureLoaded('/ch/1/fdr')
			await vi.advanceTimersByTimeAsync(0)
			expect(requests).toHaveLength(2)
		})

		it('uses the configured request timeout', async () => {
			handler.setTimeout(1000)
			handler.ensureLoaded('/ch/1/fdr')
			await vi.advanceTimersByTimeAsync(999)
			expect(failed).toEqual([])

			await vi.advanceTimersByTimeAsync(1)
			expect(failed).toEqual(['/ch/1/fdr'])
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
