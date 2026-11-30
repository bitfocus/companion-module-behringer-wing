import { beforeEach, describe, expect, it } from 'vitest'
import type { CompanionBooleanFeedbackDefinition } from '@companion-module/base'
import { createCommonFeedbacks } from '../common.js'
import { FeedbackId } from '../utils.js'
import { callbackContext, createFakeInstance, feedbackEvent, type FakeInstance } from '../../__tests__/mock/instance.js'

describe('Mute feedback', () => {
	let fake: FakeInstance
	let mute: CompanionBooleanFeedbackDefinition

	const run = async (options: Record<string, string | number>, previous?: Record<string, string | number>) =>
		mute.callback(feedbackEvent(FeedbackId.Mute, options, previous ?? null), callbackContext)

	beforeEach(() => {
		fake = createFakeInstance()
		mute = createCommonFeedbacks(fake.self)[FeedbackId.Mute] as CompanionBooleanFeedbackDefinition
	})

	it('is true when the desk mute matches the selected state', async () => {
		fake.state.set('/ch/1/mute', [{ type: 'i', value: 1 }])
		expect(await run({ sel: '/ch/1', mute: 1 })).toBe(true)
		expect(await run({ sel: '/ch/1', mute: 0 })).toBe(false)
	})

	it('is false while the desk value is unknown', async () => {
		expect(await run({ sel: '/ch/1', mute: 1 })).toBe(false)
	})

	it('subscribes to the mute path and requests it from the desk once', async () => {
		await run({ sel: '/ch/1', mute: 1 })
		await run({ sel: '/ch/1', mute: 1 })

		expect(fake.subscriptions.getFeedbacks('/ch/1/mute')).toEqual([FeedbackId.Mute])
		expect(fake.ensureLoaded).toHaveBeenCalledTimes(1)
		expect(fake.ensureLoaded).toHaveBeenCalledWith('/ch/1/mute')
	})

	it('moves the subscription when the selected channel changes', async () => {
		await run({ sel: '/ch/1', mute: 1 })
		await run({ sel: '/ch/2', mute: 1 }, { sel: '/ch/1', mute: 1 })

		expect(fake.subscriptions.getFeedbacks('/ch/1/mute')).toEqual([])
		expect(fake.subscriptions.getFeedbacks('/ch/2/mute')).toEqual([FeedbackId.Mute])
	})

	it('drops the subscription when the feedback is removed', async () => {
		await run({ sel: '/ch/1', mute: 1 })
		await mute.unsubscribe?.(feedbackEvent(FeedbackId.Mute, { sel: '/ch/1', mute: 1 }), callbackContext)

		expect(fake.subscriptions.getFeedbacks('/ch/1/mute')).toEqual([])
	})
})
