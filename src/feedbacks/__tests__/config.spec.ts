import { beforeEach, describe, expect, it } from 'vitest'
import { FeedbackId } from '../utils.js'
import { createFakeInstance, type FakeInstance } from '../../__tests__/mock/instance.js'
import { getFeedback } from './helpers.js'

describe('Configuration feedbacks', () => {
	let fake: FakeInstance

	beforeEach(() => {
		fake = createFakeInstance()
	})

	it.each([
		[FeedbackId.SoloDim, 'dim', '/cfg/solo/$dim'],
		[FeedbackId.SoloMono, 'mono', '/cfg/solo/$mono'],
		[FeedbackId.SoloLRSwap, 'swap', '/cfg/solo/$flip'],
	])('%s follows %s at %s', async (id, option, path) => {
		const fb = getFeedback(fake, id)
		expect(await fb.run({ [option]: 1 })).toBe(false)
		expect(fake.ensureLoaded).toHaveBeenCalledWith(path)

		fake.state.set(path, [{ type: 'i', value: 1 }])
		expect(await fb.run({ [option]: 1 })).toBe(true)
		expect(await fb.run({ [option]: 0 })).toBe(false)
	})

	describe('Talkback', () => {
		it('follows the on state of the selected talkback', async () => {
			const fb = getFeedback(fake, FeedbackId.Talkback)
			fake.state.set('/cfg/talk/B/$on', [{ type: 'i', value: 1 }])
			expect(await fb.run({ tb: 'B', on: 1 })).toBe(true)
			expect(await fb.run({ tb: 'A', on: 1 })).toBe(false)
			expect(fake.subscriptions.getFeedbacks('/cfg/talk/A/$on')).toEqual([FeedbackId.Talkback])
		})

		it('moves its subscription when the talkback changes', async () => {
			const fb = getFeedback(fake, FeedbackId.Talkback)
			await fb.run({ tb: 'A', on: 1 })
			await fb.run({ tb: 'B', on: 1 }, { tb: 'A', on: 1 })
			expect(fake.subscriptions.getFeedbacks('/cfg/talk/A/$on')).toEqual([])
			expect(fake.subscriptions.getFeedbacks('/cfg/talk/B/$on')).toEqual([FeedbackId.Talkback])
		})
	})

	describe('Talkback Assign', () => {
		it.each([
			['/bus/3', '/cfg/talk/A/B3'],
			['/mtx/2', '/cfg/talk/A/MX2'],
			['/main/1', '/cfg/talk/A/M1'],
		])('reads the assignment to %s from %s', async (dest, path) => {
			const fb = getFeedback(fake, FeedbackId.TalkbackAssign)
			fake.state.set(path, [{ type: 'i', value: 1 }])
			expect(await fb.run({ tb: 'A', dest, assign: 1 })).toBe(true)
			expect(await fb.run({ tb: 'A', dest, assign: 0 })).toBe(false)
		})

		it('is false and subscribes nothing for a destination that is no bus, matrix or main', async () => {
			const fb = getFeedback(fake, FeedbackId.TalkbackAssign)
			expect(await fb.run({ tb: 'A', dest: '/ch/1', assign: 0 })).toBe(false)
			expect(fake.ensureLoaded).not.toHaveBeenCalled()
		})

		it('is false while the assignment is unknown', async () => {
			const fb = getFeedback(fake, FeedbackId.TalkbackAssign)
			expect(await fb.run({ tb: 'A', dest: '/bus/1', assign: 0 })).toBe(false)
		})
	})
})
