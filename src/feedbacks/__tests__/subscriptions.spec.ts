import { beforeEach, describe, expect, it } from 'vitest'
import { createFeedbacks } from '../index.js'
import { FeedbackId } from '../utils.js'
import { createFakeInstance, type FakeInstance } from '../../__tests__/mock/instance.js'
import { getFeedback } from './helpers.js'

describe('feedback subscriptions', () => {
	let fake: FakeInstance

	beforeEach(() => {
		fake = createFakeInstance()
	})

	it('registers every feedback id', () => {
		expect(Object.keys(createFeedbacks(fake.desk, fake.feedbackHooks)).sort()).toEqual(Object.values(FeedbackId).sort())
	})

	it('keeps a shared path subscribed until the last instance unsubscribes', async () => {
		const fb = getFeedback(fake, FeedbackId.SoloDim)
		await fb.run({ dim: 1 }, null, 'a')
		await fb.run({ dim: 0 }, null, 'b')
		expect(fake.ensureLoaded).toHaveBeenCalledTimes(2)

		await fb.unsubscribe({ dim: 1 }, 'a')
		expect(fake.subscriptions.getFeedbacks('/cfg/solo/$dim')).toEqual([FeedbackId.SoloDim])

		await fb.unsubscribe({ dim: 0 }, 'b')
		expect(fake.subscriptions.getFeedbacks('/cfg/solo/$dim')).toEqual([])
	})

	it('lists different feedback types watching the same path once each', async () => {
		await getFeedback(fake, FeedbackId.Mute).run({ sel: '/ch/1', mute: 1 }, null, 'a')
		await getFeedback(fake, FeedbackId.Mute).run({ sel: '/ch/1', mute: 0 }, null, 'b')
		expect(fake.subscriptions.getFeedbacks('/ch/1/mute')).toEqual([FeedbackId.Mute])
	})

	it('keeps paths shared by the old and new options when options change', async () => {
		const fb = getFeedback(fake, FeedbackId.InsertOn)
		await fb.run({ insert: 'pre', sel: '/ch/1', on: 1 })
		await fb.run({ insert: 'post', sel: '/ch/1', on: 0 }, { insert: 'pre', sel: '/ch/1', on: 1 })

		expect(fake.subscriptions.getFeedbacks('/ch/1/preins/on')).toEqual([FeedbackId.InsertOn])
		expect(fake.subscriptions.getFeedbacks('/ch/1/postins/on')).toEqual([FeedbackId.InsertOn])
		expect(fake.ensureLoaded).toHaveBeenCalledTimes(2)
	})

	it('unsubscribes every path of a multi-path feedback', async () => {
		const fb = getFeedback(fake, FeedbackId.InsertOn)
		await fb.run({ insert: 'both', sel: '/mtx/2', on: 1 })
		await fb.unsubscribe({ insert: 'both', sel: '/mtx/2', on: 1 })
		expect(fake.subscriptions.getFeedbacks('/mtx/2/preins/on')).toEqual([])
		expect(fake.subscriptions.getFeedbacks('/mtx/2/postins/on')).toEqual([])
	})

	it('requests a path again after it was unsubscribed and re-added', async () => {
		const fb = getFeedback(fake, FeedbackId.PlayerState)
		await fb.run({ state: 'PLAY' })
		await fb.unsubscribe({ state: 'PLAY' })
		await fb.run({ state: 'PLAY' })
		expect(fake.ensureLoaded).toHaveBeenCalledTimes(2)
	})

	it('does not touch other instances when one changes options', async () => {
		const fb = getFeedback(fake, FeedbackId.Talkback)
		await fb.run({ tb: 'A', on: 1 }, null, 'a')
		await fb.run({ tb: 'A', on: 1 }, null, 'b')
		await fb.run({ tb: 'B', on: 1 }, { tb: 'A', on: 1 }, 'a')
		expect(fake.subscriptions.getFeedbacks('/cfg/talk/A/$on')).toEqual([FeedbackId.Talkback])
	})
})
