import { beforeEach, describe, expect, it } from 'vitest'
import { FeedbackId } from '../utils.js'
import { getFeedback, type FeedbackRunner } from './helpers.js'
import { instant, setupActions, type ActionHarness } from '../../actions/__tests__/helpers.js'
import { CommonActions } from '../../actions/common.js'
import { OscActionId } from '../../actions/osc.js'
import { MatrixActions } from '../../actions/matrix.js'

describe('Changed Since Stored feedback', () => {
	let h: ActionHarness
	let feedback: FeedbackRunner
	const checked = () => h.fake.checkFeedbacks.mock.calls

	beforeEach(() => {
		h = setupActions()
		feedback = getFeedback(h.fake, FeedbackId.ChangedSinceStored)
	})

	describe('fader', () => {
		const options = { parameter: 'fader', sel: '/ch/1' }

		it('is false when nothing is stored', async () => {
			h.fake.setDesk('/ch/1/fdr', -10)
			expect(await feedback.run(options)).toBe(false)
		})

		it('is false right after Store and true once the fader moves', async () => {
			h.fake.setDesk('/ch/1/fdr', -10)
			await h.run(CommonActions.StoreFader, { sel: '/ch/1' })
			expect(await feedback.run(options)).toBe(false)

			h.fake.setDesk('/ch/1/fdr', -6)
			expect(await feedback.run(options)).toBe(true)
		})

		it("ignores a difference below the console's 0.1 dB step", async () => {
			h.fake.setDesk('/ch/1/fdr', -10)
			await h.run(CommonActions.StoreFader, { sel: '/ch/1' })
			h.fake.setDesk('/ch/1/fdr', -10.03)
			expect(await feedback.run(options)).toBe(false)
		})

		it('treats a stored and a live fully closed fader as equal', async () => {
			h.fake.setDesk('/ch/1/fdr', -144)
			await h.run(CommonActions.StoreFader, { sel: '/ch/1' })
			h.fake.setDesk('/ch/1/fdr', '-oo')
			expect(await feedback.run(options)).toBe(false)
		})

		it('is false right after Restore', async () => {
			h.fake.setDesk('/ch/1/fdr', -10)
			await h.run(CommonActions.StoreFader, { sel: '/ch/1' })
			h.fake.setDesk('/ch/1/fdr', -6)
			await h.run(CommonActions.RestoreFader, { sel: '/ch/1', ...instant })
			expect(await feedback.run(options)).toBe(false)
		})

		it('rechecks when Store or Restore runs', async () => {
			h.fake.setDesk('/ch/1/fdr', -10)
			await h.run(CommonActions.StoreFader, { sel: '/ch/1' })
			expect(checked()).toEqual([[FeedbackId.ChangedSinceStored]])
			checked().length = 0
			await h.run(CommonActions.RestoreFader, { sel: '/ch/1', ...instant })
			expect(checked()).toEqual([[FeedbackId.ChangedSinceStored]])
		})
	})

	describe('gain', () => {
		const options = { parameter: 'gain', input: '/ch/7' }

		it('is false when nothing is stored', async () => {
			h.fake.setDesk('/ch/7/in/set/$g', 12)
			expect(await feedback.run(options)).toBe(false)
		})

		it('follows Store, a gain change and Restore', async () => {
			h.fake.setDesk('/ch/7/in/set/$g', 12)
			await h.run(CommonActions.StoreGain, { sel: '/ch/7' })
			expect(await feedback.run(options)).toBe(false)

			h.fake.setDesk('/ch/7/in/set/$g', 12.5)
			expect(await feedback.run(options)).toBe(true)

			await h.run(CommonActions.RestoreGain, { sel: '/ch/7', ...instant })
			expect(await feedback.run(options)).toBe(false)
		})
	})

	describe('matrix direct input level', () => {
		it('rechecks when Store or Recall runs', async () => {
			h.fake.setDesk('/mtx/1/dir/lvl', -10)
			await h.run(MatrixActions.MatrixDirectInStoreFader, { sel: '/mtx/1' })
			expect(checked()).toEqual([[FeedbackId.ChangedSinceStored]])
			checked().length = 0
			await h.run(MatrixActions.MatrixDirectInRecallFader, { sel: '/mtx/1', ...instant })
			expect(checked()).toEqual([[FeedbackId.ChangedSinceStored]])
		})
	})

	describe('OSC value', () => {
		const path = '/fx/1/par/3'
		const options = { parameter: 'osc', path }

		it('is false when nothing is stored', async () => {
			h.fake.setDesk(path, 0.1)
			expect(await feedback.run(options)).toBe(false)
		})

		it('follows Store, a change and Restore', async () => {
			h.fake.setDesk(path, 0.1)
			await h.run(OscActionId.StoreOscValue, { path })
			expect(await feedback.run(options)).toBe(false)

			h.fake.setDesk(path, 0.25)
			expect(await feedback.run(options)).toBe(true)

			await h.run(OscActionId.RestoreOscValue, { path, ...instant })
			expect(await feedback.run(options)).toBe(false)
		})

		it('treats the float32 echo of the stored value as unchanged', async () => {
			h.fake.setDesk(path, 0.1)
			await h.run(OscActionId.StoreOscValue, { path })
			h.fake.setDesk(path, Math.fround(0.1))
			expect(await feedback.run(options)).toBe(false)
		})

		it('rechecks when Store or Restore runs', async () => {
			h.fake.setDesk(path, 0.1)
			await h.run(OscActionId.StoreOscValue, { path })
			expect(checked()).toEqual([[FeedbackId.ChangedSinceStored]])
			checked().length = 0
			await h.run(OscActionId.RestoreOscValue, { path, ...instant })
			expect(checked()).toEqual([[FeedbackId.ChangedSinceStored]])
		})

		it('subscribes to the path so console changes recheck it', async () => {
			await feedback.run(options)
			expect(h.fake.feedbackPaths.getFeedbacks(path)).toEqual([FeedbackId.ChangedSinceStored])
		})

		it('is false for an invalid path', async () => {
			expect(await feedback.run({ parameter: 'osc', path: 'fx/1' })).toBe(false)
		})
	})
})
