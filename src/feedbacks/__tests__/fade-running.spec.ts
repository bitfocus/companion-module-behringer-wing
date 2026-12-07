import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest'
import { FeedbackId } from '../utils.js'
import { actionEvent, callbackContext, createFakeInstance, type FakeInstance } from '../../__tests__/mock/instance.js'
import { createActions } from '../../actions/index.js'
import { instant } from '../../actions/__tests__/helpers.js'
import { getFeedback, type FeedbackRunner } from './helpers.js'

describe('Fade Running feedback', () => {
	let fake: FakeInstance
	let fb: FeedbackRunner
	let checkFeedbacks: Mock<(...ids: string[]) => void>

	const ch1 = { target: 'fader', sel: '/ch/1' }

	beforeEach(() => {
		vi.useFakeTimers()
		fake = createFakeInstance()
		checkFeedbacks = vi.fn<(...ids: string[]) => void>()
		fake.self.checkFeedbacks = checkFeedbacks
		fb = getFeedback(fake, FeedbackId.FadeRunning)
	})

	afterEach(() => {
		fake.self.transitions.stopAll()
		vi.useRealTimers()
	})

	it('is true while a fader fade runs and false once it ends', async () => {
		expect(await fb.run(ch1)).toBe(false)

		fake.self.transitions.run('/ch/1/fdr', -30, 0, 1000)
		expect(await fb.run(ch1)).toBe(true)

		await vi.advanceTimersByTimeAsync(2000)
		expect(await fb.run(ch1)).toBe(false)
	})

	it('rechecks when a fade starts and when it ends', async () => {
		fake.self.transitions.run('/ch/1/fdr', -30, 0, 1000)
		expect(checkFeedbacks).toHaveBeenCalledWith(FeedbackId.FadeRunning)

		checkFeedbacks.mockClear()
		await vi.advanceTimersByTimeAsync(500)
		expect(checkFeedbacks).not.toHaveBeenCalled()

		await vi.advanceTimersByTimeAsync(1000)
		expect(checkFeedbacks).toHaveBeenCalledWith(FeedbackId.FadeRunning)
	})

	it('stays true when a fade is replaced by another and ends with the new one', async () => {
		fake.self.transitions.run('/ch/1/fdr', -30, 0, 1000)
		await vi.advanceTimersByTimeAsync(500)

		checkFeedbacks.mockClear()
		fake.self.transitions.run('/ch/1/fdr', -10, -30, 1000)
		expect(checkFeedbacks).toHaveBeenCalledWith(FeedbackId.FadeRunning)

		await vi.advanceTimersByTimeAsync(700)
		expect(await fb.run(ch1)).toBe(true)

		await vi.advanceTimersByTimeAsync(500)
		expect(await fb.run(ch1)).toBe(false)
	})

	it('turns false when a fade is replaced by an instant change', async () => {
		fake.self.transitions.run('/ch/1/fdr', -30, 0, 1000)

		checkFeedbacks.mockClear()
		fake.self.transitions.run('/ch/1/fdr', -30, -5, 0)
		expect(checkFeedbacks).toHaveBeenCalledWith(FeedbackId.FadeRunning)
		expect(await fb.run(ch1)).toBe(false)
	})

	it('turns false when all fades are cancelled', async () => {
		fake.self.transitions.run('/ch/1/fdr', -30, 0, 1000)

		checkFeedbacks.mockClear()
		fake.self.transitions.stopAll()
		expect(checkFeedbacks).toHaveBeenCalledWith(FeedbackId.FadeRunning)
		expect(await fb.run(ch1)).toBe(false)
	})

	it('does not recheck an instant change when no fade was running', () => {
		fake.self.transitions.run('/ch/1/fdr', -30, -5, 0)
		expect(checkFeedbacks).not.toHaveBeenCalled()
	})

	it('tracks fades on different targets separately', async () => {
		const ch2 = { target: 'fader', sel: '/ch/2' }
		fake.self.transitions.run('/ch/1/fdr', -30, 0, 500)
		fake.self.transitions.run('/ch/2/fdr', -30, 0, 1500)
		expect(await fb.run(ch1)).toBe(true)
		expect(await fb.run(ch2)).toBe(true)
		expect(await fb.run({ target: 'fader', sel: '/ch/3' })).toBe(false)

		await vi.advanceTimersByTimeAsync(1000)
		expect(await fb.run(ch1)).toBe(false)
		expect(await fb.run(ch2)).toBe(true)
		expect(await fb.run({ target: 'any' })).toBe(true)

		await vi.advanceTimersByTimeAsync(1000)
		expect(await fb.run({ target: 'any' })).toBe(false)
	})

	it.each([
		['/mtx/3/dir', '/mtx/3/dir/lvl'],
		['/cfg/mon/1', '/cfg/mon/1/lvl'],
		['/dca/2', '/dca/2/fdr'],
	])('follows a fade on %s', async (sel, path) => {
		fake.self.transitions.run(path, -30, 0, 1000)
		expect(await fb.run({ target: 'fader', sel })).toBe(true)
	})

	it('follows a send level fade', async () => {
		const send = { target: 'send', src: '/ch/1', dest: '/bus/2' }
		expect(await fb.run(send)).toBe(false)
		fake.self.transitions.run('/ch/1/send/2/lvl', -30, 0, 1000)
		expect(await fb.run(send)).toBe(true)
		expect(await fb.run(ch1)).toBe(false)
	})

	it('follows a fade started by the Set Level action', async () => {
		const actions = createActions(fake.desk, fake.actionHooks)
		fake.setDesk('/ch/1/fdr', -30)
		const setFader = actions['set-fader']
		if (!setFader) throw new Error('No Set Level action')
		await setFader.callback(
			actionEvent('set-fader', { sel: '/ch/1', level: 0, ...instant, fadeDuration: 1000 }),
			callbackContext,
		)
		expect(await fb.run(ch1)).toBe(true)

		await vi.advanceTimersByTimeAsync(1500)
		expect(await fb.run(ch1)).toBe(false)
	})

	it('subscribes to no desk paths', async () => {
		await fb.run(ch1)
		expect(fake.ensureLoaded).not.toHaveBeenCalled()
	})
})
