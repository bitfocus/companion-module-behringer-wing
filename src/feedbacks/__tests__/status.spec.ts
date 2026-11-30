import { beforeEach, describe, expect, it } from 'vitest'
import { FeedbackId } from '../utils.js'
import { createFakeInstance, type FakeInstance } from '../../__tests__/mock/instance.js'
import { getFeedback } from './helpers.js'

describe('status feedbacks', () => {
	let fake: FakeInstance

	beforeEach(() => {
		fake = createFakeInstance()
	})

	describe('Main/Alt Input Source', () => {
		it('treats a desk value of 0 as Main and 1 as Alt', async () => {
			const fb = getFeedback(fake, FeedbackId.MainAltSwitch)
			fake.state.set('/io/altsw', [{ type: 'i', value: 0 }])
			expect(await fb.run({ sel: '1' })).toBe(true)
			expect(await fb.run({ sel: '0' })).toBe(false)

			fake.state.set('/io/altsw', [{ type: 'i', value: 1 }])
			expect(await fb.run({ sel: '0' })).toBe(true)
			expect(await fb.run({ sel: '1' })).toBe(false)
		})

		it('is false for both choices while unknown', async () => {
			const fb = getFeedback(fake, FeedbackId.MainAltSwitch)
			expect(await fb.run({ sel: '1' })).toBe(false)
			expect(await fb.run({ sel: '0' })).toBe(false)
		})
	})

	describe('AES Status', () => {
		it('compares the status string of the selected interface', async () => {
			const fb = getFeedback(fake, FeedbackId.AesStatus)
			fake.setDesk('/$stat/B/stat', 'ERR')
			expect(await fb.run({ aes: 'B', status: 'ERR' })).toBe(true)
			expect(await fb.run({ aes: 'B', status: 'OK' })).toBe(false)
			expect(await fb.run({ aes: 'A', status: 'ERR' })).toBe(false)
			expect(fake.subscriptions.getFeedbacks('/$stat/A/stat')).toEqual([FeedbackId.AesStatus])
		})

		it('matches the "Not Connected" status', async () => {
			const fb = getFeedback(fake, FeedbackId.AesStatus)
			fake.setDesk('/$stat/C/stat', '-')
			expect(await fb.run({ aes: 'C', status: '-' })).toBe(true)
		})
	})

	it.each([
		[FeedbackId.RecorderState, '/rec/$actstate', 'REC', 'STOP'],
		[FeedbackId.PlayerState, '/play/$actstate', 'PLAY', 'PAUSE'],
	])('%s compares the state string at %s', async (id, path, active, other) => {
		const fb = getFeedback(fake, id)
		expect(await fb.run({ state: active })).toBe(false)
		fake.setDesk(path, active)
		expect(await fb.run({ state: active })).toBe(true)
		expect(await fb.run({ state: other })).toBe(false)
		expect(fake.ensureLoaded).toHaveBeenCalledWith(path)
	})

	describe('WLive', () => {
		it('playback state follows the selected card', async () => {
			const fb = getFeedback(fake, FeedbackId.WLivePlaybackState)
			fake.setDesk('/cards/wlive/2/$stat/state', 'PLAY')
			expect(await fb.run({ card: 2, state: 'PLAY' })).toBe(true)
			expect(await fb.run({ card: 2, state: 'REC' })).toBe(false)
			expect(await fb.run({ card: 1, state: 'PLAY' })).toBe(false)
		})

		it('SD state follows the selected card', async () => {
			const fb = getFeedback(fake, FeedbackId.WLiveSDState)
			fake.setDesk('/cards/wlive/1/$stat/sdstate', 'READY')
			expect(await fb.run({ card: 1, state: 'READY' })).toBe(true)
			expect(await fb.run({ card: 1, state: 'ERROR' })).toBe(false)
		})

		it('moves the subscription when the card changes', async () => {
			const fb = getFeedback(fake, FeedbackId.WLiveSDState)
			await fb.run({ card: 1, state: 'READY' })
			await fb.run({ card: 2, state: 'READY' }, { card: 1, state: 'READY' })
			expect(fake.subscriptions.getFeedbacks('/cards/wlive/1/$stat/sdstate')).toEqual([])
			expect(fake.subscriptions.getFeedbacks('/cards/wlive/2/$stat/sdstate')).toEqual([FeedbackId.WLiveSDState])
		})
	})
})
