import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { captureLogs } from '../../__tests__/log-capture.js'
import { CommonActions } from '../common.js'
import { MatrixActions } from '../matrix.js'
import { WingModel } from '../../models/types.js'
import { instant, setupActions, type ActionHarness } from './helpers.js'

const logs = captureLogs()

describe('Fader actions', () => {
	let h: ActionHarness

	beforeEach(() => {
		h = setupActions()
	})

	describe('Set Level', () => {
		it.each([
			['/ch/1', '/ch/1/fdr'],
			['/aux/2', '/aux/2/fdr'],
			['/bus/3', '/bus/3/fdr'],
			['/mtx/4', '/mtx/4/fdr'],
			['/main/1', '/main/1/fdr'],
			['/dca/16', '/dca/16/fdr'],
			['/ch/01', '/ch/1/fdr'],
		])('sets the fader of %s', async (sel, path) => {
			await h.run(CommonActions.SetFader, { sel, level: -5, ...instant })
			expect(h.fake.sent).toEqual([{ path, value: -5 }])
		})

		it('treats the legacy -oo level as -144 dB', async () => {
			await h.run(CommonActions.SetFader, { sel: '/ch/1', level: '-oo', ...instant })
			expect(h.fake.sent).toEqual([{ path: '/ch/1/fdr', value: -144 }])
		})

		it('rejects a level that is not a number and sends nothing', async () => {
			await expect(h.run(CommonActions.SetFader, { sel: '/ch/1', level: 'loud', ...instant })).rejects.toThrow()
			expect(h.fake.sent).toEqual([])
		})

		// Companion skips the action when an expression gives a value the field rejects, such as -oo.
		it('lets every level field pass -oo from an expression on to the action', () => {
			const { actions } = setupActions(WingModel.Rack)
			const levelFields = Object.entries(actions).flatMap(([id, def]) =>
				(def ? def.options : [])
					.filter((o) => o.type === 'number' && o.id === 'level')
					.map((o) => [id, o.allowInvalidValues === true]),
			)
			expect(levelFields.length).toBeGreaterThan(0)
			expect(levelFields.filter(([, allowed]) => !allowed)).toEqual([])
		})
	})

	describe('Fades', () => {
		beforeEach(() => {
			vi.useFakeTimers()
		})
		afterEach(() => {
			vi.useRealTimers()
		})

		it('fades from the desk value to the target over the fade duration', async () => {
			h.fake.setDesk('/ch/1/fdr', -10)
			await h.run(CommonActions.SetFader, { sel: '/ch/1', level: 0, ...instant, fadeDuration: 1000 })
			expect(h.fake.sent).toEqual([])

			vi.advanceTimersByTime(1000)

			expect(h.fake.sent).toHaveLength(20)
			expect(h.fake.sent.every((s) => s.path === '/ch/1/fdr')).toBe(true)
			expect(h.fake.sent[0].value).toBeCloseTo(-9.5)
			expect(h.fake.sent.at(-1)?.value).toBe(0)
		})

		it('stops sending once the fade has finished', async () => {
			h.fake.setDesk('/ch/1/fdr', -10)
			await h.run(CommonActions.SetFader, { sel: '/ch/1', level: 0, ...instant, fadeDuration: 200 })
			vi.advanceTimersByTime(5000)
			expect(h.fake.sent).toHaveLength(4)
		})

		it('jumps straight to the target when the desk value is unknown', async () => {
			await h.run(CommonActions.SetFader, { sel: '/ch/1', level: -3, ...instant, fadeDuration: 1000 })
			expect(h.fake.sent).toEqual([{ path: '/ch/1/fdr', value: -3 }])
		})

		it('fades panorama linearly rather than on the dB curve', async () => {
			h.fake.setDesk('/ch/1/pan', -100)
			await h.run(CommonActions.SetPanorama, { sel: '/ch/1', pan: 100, ...instant, fadeDuration: 200 })
			vi.advanceTimersByTime(200)
			expect(h.fake.sent.map((s) => s.value)).toEqual([-50, 0, 50, 100])
		})

		it('restarts a fade on the same path instead of running two', async () => {
			h.fake.setDesk('/ch/1/fdr', -10)
			await h.run(CommonActions.SetFader, { sel: '/ch/1', level: 0, ...instant, fadeDuration: 1000 })
			vi.advanceTimersByTime(100)
			await h.run(CommonActions.SetFader, { sel: '/ch/1', level: -20, ...instant })
			vi.advanceTimersByTime(1000)
			expect(h.fake.sent.at(-1)).toEqual({ path: '/ch/1/fdr', value: -20 })
			expect(h.fake.sent).toHaveLength(3)
		})
	})

	describe('Adjust Level', () => {
		it('adds the delta to the desk value', async () => {
			h.fake.setDesk('/bus/1/fdr', -10)
			await h.run(CommonActions.DeltaFader, { sel: '/bus/1', delta: 3, ...instant })
			expect(h.fake.sent).toEqual([{ path: '/bus/1/fdr', value: -7 }])
		})

		it('starts from -90 dB when the fader is at -oo', async () => {
			h.fake.setDesk('/ch/1/fdr', -144)
			await h.run(CommonActions.DeltaFader, { sel: '/ch/1', delta: 10, ...instant })
			expect(h.fake.sent).toEqual([{ path: '/ch/1/fdr', value: -80 }])
		})

		it('sends nothing while the desk value is unknown', async () => {
			await h.run(CommonActions.DeltaFader, { sel: '/ch/1', delta: 10, ...instant })
			expect(h.fake.sent).toEqual([])
		})

		it('undoes the last adjustment once', async () => {
			h.fake.setDesk('/ch/1/fdr', -10)
			await h.run(CommonActions.DeltaFader, { sel: '/ch/1', delta: 4, ...instant })
			await h.run(CommonActions.UndoDeltaFader, { sel: '/ch/1', ...instant })
			await h.run(CommonActions.UndoDeltaFader, { sel: '/ch/1', ...instant })
			expect(h.fake.sent.map((s) => s.value)).toEqual([-6, -10, -10])
		})

		it('requests the fader value from the desk when subscribed', async () => {
			await h.subscribe(CommonActions.DeltaFader, { sel: '/main/2' })
			expect(h.fake.ensureLoaded).toHaveBeenCalledWith('/main/2/fdr')
		})
	})

	describe('Store and Restore Level', () => {
		it('restores the stored value after the fader moved', async () => {
			h.fake.setDesk('/ch/7/fdr', -12)
			await h.run(CommonActions.StoreFader, { sel: '/ch/7' })
			h.fake.setDesk('/ch/7/fdr', 5)
			await h.run(CommonActions.RestoreFader, { sel: '/ch/7', ...instant })
			expect(h.fake.sent).toEqual([{ path: '/ch/7/fdr', value: -12 }])
		})

		it('stores nothing while the desk value is unknown', async () => {
			await h.run(CommonActions.StoreFader, { sel: '/ch/7' })
			h.fake.setDesk('/ch/7/fdr', -20)
			await h.run(CommonActions.StoreFader, { sel: '/ch/7' })
			await h.run(CommonActions.RestoreFader, { sel: '/ch/7', ...instant })
			expect(h.fake.sent).toEqual([{ path: '/ch/7/fdr', value: -20 }])
		})
	})

	describe('Restore before Store', () => {
		it.each([
			[CommonActions.RestoreGain, 'Restore Gain', { sel: '/ch/7' }, '/ch/7/in/set/$g'],
			[CommonActions.RestoreFader, 'Restore Level', { sel: '/ch/7' }, '/ch/7/fdr'],
			[CommonActions.RestorePanorama, 'Restore Panorama', { sel: '/bus/2' }, '/bus/2/pan'],
			[CommonActions.RestoreSendFader, 'Restore Send Level', { src: '/ch/1', dest: '/bus/1' }, '/ch/1/send/1/lvl'],
			[
				CommonActions.RestoreSendPanorama,
				'Restore Send Panorama',
				{ src: '/ch/1', dest: '/bus/1' },
				'/ch/1/send/1/pan',
			],
			[MatrixActions.MatrixDirectInRecallFader, 'Recall Direct Input Level', { sel: '/mtx/8' }, '/mtx/8/dir/lvl'],
		])('%s warns and sends nothing', async (actionId, name, options, path) => {
			h.fake.setDesk(path, -10)
			await h.run(actionId, { ...options, ...instant })
			expect(h.fake.sent).toEqual([])
			expect(logs.warn).toHaveBeenCalledExactlyOnceWith(`${name} skipped: nothing stored for ${path}`)
		})
	})
})
