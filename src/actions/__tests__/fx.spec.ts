import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { captureLogs } from '../../__tests__/log-capture.js'
import { FxActionId } from '../fx.js'
import { createActions } from '../index.js'
import { actionEvent, callbackContext } from '../../__tests__/mock/instance.js'
import { setupActions, type ActionHarness } from './helpers.js'

const logs = captureLogs()

describe('FX actions', () => {
	describe('Tap Tempo (#244)', () => {
		let h: ActionHarness

		beforeEach(() => {
			vi.useFakeTimers()
			h = setupActions()
			h.fake.setDesk('/fx/3/mdl', 'ST-DL')
		})

		afterEach(() => {
			vi.useRealTimers()
		})

		async function tapAt(...gapsMs: number[]): Promise<void> {
			await h.run(FxActionId.TapTempo, { fx: '3' })
			for (const gap of gapsMs) {
				vi.advanceTimersByTime(gap)
				await h.run(FxActionId.TapTempo, { fx: '3' })
			}
		}

		it('sends nothing on the first tap', async () => {
			await tapAt()
			expect(h.fake.sent).toEqual([])
		})

		it('sets the delay time to the interval between two taps', async () => {
			await tapAt(500)
			expect(h.fake.sent).toEqual([{ path: '/fx/3/time', value: 500 }])
		})

		it('averages the last four intervals', async () => {
			await tapAt(400, 500, 600, 500, 1000)
			expect(h.fake.sent.map((c) => c.value)).toEqual([400, 450, 500, 500, 650])
		})

		it('rounds the average to whole milliseconds', async () => {
			await tapAt(500, 501)
			expect(h.fake.sent.at(-1)).toEqual({ path: '/fx/3/time', value: 501 })
		})

		it('starts a new measurement after a pause longer than three seconds', async () => {
			await tapAt(400, 3001, 600)
			expect(h.fake.sent.map((c) => c.value)).toEqual([400, 600])
		})

		it('still measures a pause of exactly three seconds', async () => {
			await tapAt(3000)
			expect(h.fake.sent.map((c) => c.value)).toEqual([3000])
		})

		// Ranges of each model's TIME parameter, from libwing 1.0.6 propmap.jsonl
		it.each([
			['ST-DL', 2500, 2500],
			['DEL/REV', 2500, 2500],
			['TAP-DL', 2500, 2000],
			['TAPE-DL', 900, 650],
			['TAPE-DL', 40, 60],
		])('clamps the time for %s: %i ms taps set %i ms', async (model, interval, expected) => {
			h.fake.setDesk('/fx/3/mdl', model)
			await tapAt(interval)
			expect(h.fake.sent).toEqual([{ path: '/fx/3/time', value: expected }])
		})

		it('never sends less than one millisecond', async () => {
			await tapAt(0)
			expect(h.fake.sent).toEqual([{ path: '/fx/3/time', value: 1 }])
		})

		it('sends the time as a float', async () => {
			await tapAt(500)
			expect(h.fake.sendCommand).toHaveBeenCalledWith('/fx/3/time', 500, true)
		})

		it('warns and sends nothing when the loaded model has no delay time', async () => {
			h.fake.setDesk('/fx/3/mdl', 'HALL')
			await tapAt(500)
			expect(h.fake.sent).toEqual([])
			expect(logs.warn).toHaveBeenCalledTimes(1)
			expect(logs.warn.mock.calls[0][0]).toContain('HALL')
		})

		it('requests the model and sends nothing while it is unknown', async () => {
			await h.run(FxActionId.TapTempo, { fx: '7' })
			vi.advanceTimersByTime(500)
			await h.run(FxActionId.TapTempo, { fx: '7' })
			expect(h.fake.sent).toEqual([])
			expect(h.fake.ensureLoaded).toHaveBeenCalledWith('/fx/7/mdl')
		})

		it('loads the model of the chosen slot when the action is added', async () => {
			await h.subscribe(FxActionId.TapTempo, { fx: '9' })
			expect(h.fake.ensureLoaded).toHaveBeenCalledWith('/fx/9/mdl')
		})

		it('follows a model change on the desk', async () => {
			await tapAt(500)
			h.fake.setDesk('/fx/3/mdl', 'TAPE-DL')
			vi.advanceTimersByTime(900)
			await h.run(FxActionId.TapTempo, { fx: '3' })
			expect(h.fake.sent.map((c) => c.value)).toEqual([500, 650])
		})

		it('keeps the timing when the module rebuilds its actions', async () => {
			await h.run(FxActionId.TapTempo, { fx: '3' })
			vi.advanceTimersByTime(500)
			const rebuilt = createActions(h.fake.desk, h.fake.actionHooks)[FxActionId.TapTempo]
			if (!rebuilt) throw new Error('Tap Tempo action missing')
			await rebuilt.callback(actionEvent(FxActionId.TapTempo, { fx: '3' }), callbackContext)
			expect(h.fake.sent).toEqual([{ path: '/fx/3/time', value: 500 }])
		})

		it('does not share timing between module instances', async () => {
			await h.run(FxActionId.TapTempo, { fx: '3' })
			vi.advanceTimersByTime(500)
			const other = setupActions()
			other.fake.setDesk('/fx/3/mdl', 'ST-DL')
			await other.run(FxActionId.TapTempo, { fx: '3' })
			expect(other.fake.sent).toEqual([])
		})

		it('keeps separate timing for each FX slot', async () => {
			h.fake.setDesk('/fx/5/mdl', 'ST-DL')
			await h.run(FxActionId.TapTempo, { fx: '3' })
			vi.advanceTimersByTime(100)
			await h.run(FxActionId.TapTempo, { fx: '5' })
			vi.advanceTimersByTime(400)
			await h.run(FxActionId.TapTempo, { fx: '3' })
			vi.advanceTimersByTime(300)
			await h.run(FxActionId.TapTempo, { fx: '5' })
			expect(h.fake.sent).toEqual([
				{ path: '/fx/3/time', value: 500 },
				{ path: '/fx/5/time', value: 700 },
			])
		})
	})
})
