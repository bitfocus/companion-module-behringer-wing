import { beforeEach, describe, expect, it, vi } from 'vitest'
import { FeedbackId } from '../utils.js'
import { createFakeInstance, type FakeInstance } from '../../__tests__/mock/instance.js'
import { WingModel } from '../../models/types.js'
import { getFeedback } from './helpers.js'

describe('Connection State feedback', () => {
	let fake: FakeInstance

	beforeEach(() => {
		fake = createFakeInstance(WingModel.Compact)
	})

	it('matches the state the module is in', async () => {
		const fb = getFeedback(fake, FeedbackId.ConnectionState)
		expect(await fb.run({ state: 'connecting' })).toBe(true)
		expect(await fb.run({ state: 'connected' })).toBe(false)

		fake.connectionStatus.setAnswering(true)
		expect(await fb.run({ state: 'connected' })).toBe(true)
		expect(await fb.run({ state: 'connecting' })).toBe(false)

		fake.connectionStatus.reportIdentity('WING,192.168.1.10,WING-1,ngc-full,S1,3.1.0')
		expect(await fb.run({ state: 'wrong-model' })).toBe(true)
		expect(await fb.run({ state: 'connected' })).toBe(false)
	})

	it('is rechecked on every state change', () => {
		fake.connectionStatus.setAnswering(true)
		fake.connectionStatus.setAnswering(false)
		const checked = (fake.self.checkFeedbacks as ReturnType<typeof vi.fn>).mock.calls
		expect(checked).toEqual([[FeedbackId.ConnectionState], [FeedbackId.ConnectionState]])
	})

	it('subscribes to no desk path', async () => {
		await getFeedback(fake, FeedbackId.ConnectionState).run({ state: 'connected' })
		expect(fake.ensureLoaded).not.toHaveBeenCalled()
	})
})
