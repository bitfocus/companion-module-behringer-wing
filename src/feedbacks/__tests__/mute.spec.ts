import { beforeEach, describe, expect, it } from 'vitest'
import type { CompanionBooleanFeedbackDefinition } from '@companion-module/base'
import { createCommonFeedbacks } from '../common.js'
import { FeedbackId } from '../utils.js'
import { callbackContext, createFakeInstance, feedbackEvent, type FakeInstance } from '../../__tests__/mock/instance.js'

describe('Mute feedback', () => {
	let fake: FakeInstance
	let mute: CompanionBooleanFeedbackDefinition

	const run = async (
		options: Record<string, string | number | boolean>,
		previous?: Record<string, string | number | boolean>,
	) => mute.callback(feedbackEvent(FeedbackId.Mute, options, previous ?? null), callbackContext)

	beforeEach(() => {
		fake = createFakeInstance()
		mute = createCommonFeedbacks(fake.desk)[FeedbackId.Mute] as CompanionBooleanFeedbackDefinition
	})

	it('is true when the desk mute matches the selected state', async () => {
		fake.state.set('/ch/1/mute', [{ type: 'i', value: 1 }])
		expect(await run({ sel: '/ch/1', mute: 1 })).toBe(true)
		expect(await run({ sel: '/ch/1', mute: 0 })).toBe(false)
	})

	it('reads the state that replaced a cleared one without being rebuilt', async () => {
		fake.setDesk('/ch/1/mute', 1)
		fake.clearState()
		fake.setDesk('/ch/1/mute', 0)
		expect(await run({ sel: '/ch/1', mute: 0 })).toBe(true)
	})

	it('is false while the desk value is unknown', async () => {
		expect(await run({ sel: '/ch/1', mute: 1 })).toBe(false)
	})

	it('subscribes to the mute path and requests it from the desk once', async () => {
		await run({ sel: '/ch/1', mute: 1 })
		await run({ sel: '/ch/1', mute: 1 })

		expect(fake.feedbackPaths.getFeedbacks('/ch/1/mute')).toEqual([FeedbackId.Mute])
		expect(fake.ensureLoaded).toHaveBeenCalledTimes(1)
		expect(fake.ensureLoaded).toHaveBeenCalledWith('/ch/1/mute')
	})

	it('moves the subscription when the selected channel changes', async () => {
		await run({ sel: '/ch/1', mute: 1 })
		await run({ sel: '/ch/2', mute: 1 }, { sel: '/ch/1', mute: 1 })

		expect(fake.feedbackPaths.getFeedbacks('/ch/1/mute')).toEqual([])
		expect(fake.feedbackPaths.getFeedbacks('/ch/2/mute')).toEqual([FeedbackId.Mute])
	})

	it('drops the subscription when the feedback is removed', async () => {
		await run({ sel: '/ch/1', mute: 1 })
		await mute.unsubscribe?.(feedbackEvent(FeedbackId.Mute, { sel: '/ch/1', mute: 1 }), callbackContext)

		expect(fake.feedbackPaths.getFeedbacks('/ch/1/mute')).toEqual([])
	})

	describe('with DCA and mute group mutes included', () => {
		it('counts the strip as muted by its own mute or by a DCA or mute group', async () => {
			fake.state.set('/ch/1/$mute', [{ type: 'i', value: 2 }])
			expect(await run({ sel: '/ch/1', mute: 1, include_dca_mgrp: true })).toBe(true)
			expect(await run({ sel: '/ch/1', mute: 0, include_dca_mgrp: true })).toBe(false)

			fake.state.set('/ch/1/$mute', [{ type: 'i', value: 1 }])
			expect(await run({ sel: '/ch/1', mute: 1, include_dca_mgrp: true })).toBe(true)

			fake.state.set('/ch/1/$mute', [{ type: 'i', value: 0 }])
			expect(await run({ sel: '/ch/1', mute: 1, include_dca_mgrp: true })).toBe(false)
			expect(await run({ sel: '/ch/1', mute: 0, include_dca_mgrp: true })).toBe(true)
		})

		it('follows the strip own mute when the switch is off', async () => {
			fake.state.set('/ch/1/mute', [{ type: 'i', value: 0 }])
			fake.state.set('/ch/1/$mute', [{ type: 'i', value: 2 }])
			expect(await run({ sel: '/ch/1', mute: 1, include_dca_mgrp: false })).toBe(false)
		})

		it('subscribes to and requests only the path the switch selects', async () => {
			await run({ sel: '/bus/3', mute: 1, include_dca_mgrp: true })

			expect(fake.feedbackPaths.getFeedbacks('/bus/3/$mute')).toEqual([FeedbackId.Mute])
			expect(fake.feedbackPaths.getFeedbacks('/bus/3/mute')).toEqual([])
			expect(fake.ensureLoaded).toHaveBeenCalledWith('/bus/3/$mute')

			await run({ sel: '/bus/3', mute: 1 }, { sel: '/bus/3', mute: 1, include_dca_mgrp: true })

			expect(fake.feedbackPaths.getFeedbacks('/bus/3/$mute')).toEqual([])
			expect(fake.feedbackPaths.getFeedbacks('/bus/3/mute')).toEqual([FeedbackId.Mute])
			expect(fake.ensureLoaded).toHaveBeenLastCalledWith('/bus/3/mute')
		})

		it('ignores the switch for DCAs and mute groups', async () => {
			fake.state.set('/dca/2/mute', [{ type: 'i', value: 1 }])
			fake.state.set('/mgrp/4/mute', [{ type: 'i', value: 1 }])

			expect(await run({ sel: '/dca/2', mute: 1, include_dca_mgrp: true })).toBe(true)
			expect(await run({ sel: '/mgrp/4', mute: 1, include_dca_mgrp: true })).toBe(true)
			expect(fake.feedbackPaths.getFeedbacks('/dca/2/mute')).toEqual([FeedbackId.Mute])
		})
	})
})
