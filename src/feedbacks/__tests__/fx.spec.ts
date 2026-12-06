import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FeedbackId } from '../utils.js'
import { FxActionId } from '../../actions/fx.js'
import { setupActions, type ActionHarness } from '../../actions/__tests__/helpers.js'
import { getFeedback, type FeedbackRunner } from './helpers.js'

describe('FX Tempo feedback (#244)', () => {
	let h: ActionHarness
	let fb: FeedbackRunner

	beforeEach(() => {
		vi.useFakeTimers()
		h = setupActions()
		fb = getFeedback(h.fake, FeedbackId.FxTempo)
		h.fake.setDesk('/fx/3/mdl', 'ST-DL')
		h.fake.setDesk('/fx/3/time', 500)
	})

	afterEach(() => {
		vi.useRealTimers()
	})

	/** The feedback value at each of the given times, in ms after the first call */
	async function valuesAt(...times: number[]): Promise<boolean[]> {
		const start = Date.now()
		const values: boolean[] = []
		for (const t of times) {
			vi.advanceTimersByTime(start + t - Date.now())
			values.push(await fb.run({ fx: '3' }))
		}
		return values
	}

	const checkedIds = () => (h.fake.self.checkFeedbacksById as ReturnType<typeof vi.fn>).mock.calls

	it('flashes for 120 ms at the start of each beat', async () => {
		expect(await valuesAt(0, 119, 120, 499, 500, 619, 620, 1000)).toEqual([
			true,
			true,
			false,
			false,
			true,
			true,
			false,
			true,
		])
	})

	it('flashes for at most half the beat at short delay times', async () => {
		h.fake.setDesk('/fx/3/time', 100)
		expect(await valuesAt(0, 49, 50, 99, 100)).toEqual([true, true, false, false, true])
	})

	it('stays on without a timer at delay times shorter than 100 ms', async () => {
		h.fake.setDesk('/fx/3/time', 1)
		expect(await valuesAt(0, 1, 50)).toEqual([true, true, true])
		expect(vi.getTimerCount()).toBe(0)
	})

	it('asks Companion to re-check it at each switch on and off', async () => {
		await fb.run({ fx: '3' })
		vi.advanceTimersByTime(1000)
		expect(checkedIds()).toEqual([['feedback-1'], ['feedback-1'], ['feedback-1'], ['feedback-1']])
	})

	it('re-checks every feedback on the slot with one timer', async () => {
		await fb.run({ fx: '3' }, null, 'feedback-1')
		await fb.run({ fx: '3' }, null, 'feedback-2')
		expect(vi.getTimerCount()).toBe(1)
		vi.advanceTimersByTime(120)
		expect(checkedIds()).toEqual([['feedback-1', 'feedback-2']])
	})

	it('locks the beat to the last tap', async () => {
		await fb.run({ fx: '3' })
		vi.advanceTimersByTime(300)
		expect(await fb.run({ fx: '3' })).toBe(false)

		h.fake.self.checkFeedbacksById = vi.fn()
		await h.run(FxActionId.TapTempo, { fx: '3' })
		expect(checkedIds()).toEqual([['feedback-1']])
		expect(await valuesAt(0, 119, 120, 499, 500)).toEqual([true, true, false, false, true])
	})

	it('follows a delay time change on the console', async () => {
		await fb.run({ fx: '3' })
		vi.advanceTimersByTime(200)
		h.fake.setDesk('/fx/3/time', 1000)
		expect(await fb.run({ fx: '3' })).toBe(false)
		h.fake.self.checkFeedbacksById = vi.fn()
		vi.advanceTimersByTime(800)
		expect(checkedIds()).toHaveLength(1)
		expect(await valuesAt(0, 119, 120, 500, 999, 1000)).toEqual([true, true, false, false, false, true])
	})

	it('loads the model and delay time of the slot', async () => {
		await fb.run({ fx: '7' })
		expect(h.fake.ensureLoaded).toHaveBeenCalledWith('/fx/7/mdl')
		expect(h.fake.ensureLoaded).toHaveBeenCalledWith('/fx/7/time')
	})

	it('stays off without a timer while the delay time is unknown', async () => {
		h.fake.setDesk('/fx/7/mdl', 'ST-DL')
		expect(await fb.run({ fx: '7' })).toBe(false)
		expect(vi.getTimerCount()).toBe(0)
	})

	it('stays off without a timer when the model has no delay time', async () => {
		h.fake.setDesk('/fx/3/mdl', 'HALL')
		expect(await fb.run({ fx: '3' })).toBe(false)
		expect(vi.getTimerCount()).toBe(0)
	})

	it('stops when the console loads a model without a delay time', async () => {
		await fb.run({ fx: '3' })
		h.fake.setDesk('/fx/3/mdl', 'HALL')
		expect(await fb.run({ fx: '3' })).toBe(false)
		expect(vi.getTimerCount()).toBe(0)
	})

	it('stops the slot timer once the last feedback on it is removed', async () => {
		await fb.run({ fx: '3' }, null, 'feedback-1')
		await fb.run({ fx: '3' }, null, 'feedback-2')
		await fb.unsubscribe({ fx: '3' }, 'feedback-1')
		expect(vi.getTimerCount()).toBe(1)
		await fb.unsubscribe({ fx: '3' }, 'feedback-2')
		expect(vi.getTimerCount()).toBe(0)
	})

	it('leaves the old slot when switched to another one', async () => {
		await fb.run({ fx: '3' })
		await fb.run({ fx: '5' }, { fx: '3' })
		expect(vi.getTimerCount()).toBe(0)
	})
})
