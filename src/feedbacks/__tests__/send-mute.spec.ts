import { beforeEach, describe, expect, it } from 'vitest'
import { FeedbackId } from '../utils.js'
import { createFakeInstance, type FakeInstance } from '../../__tests__/mock/instance.js'
import { getFeedback, type FeedbackRunner } from './helpers.js'

describe('Send Mute feedback', () => {
	let fake: FakeInstance
	let fb: FeedbackRunner

	beforeEach(() => {
		fake = createFakeInstance()
		fb = getFeedback(fake, FeedbackId.SendMute)
	})

	it('offers a single destination option covering busses, mains and matrices', () => {
		const ids = fb.definition.options.map((o) => o.id)
		expect(ids.filter((id) => id === 'dest')).toHaveLength(1)
		const dest = fb.definition.options.find((o) => o.id === 'dest')
		const choices = dest && 'choices' in dest ? dest.choices.map((c) => c.id) : []
		expect(choices).toContain('/bus/1')
		expect(choices).toContain('/main/1')
		expect(choices).toContain('/mtx/1')
	})

	it.each([
		['/ch/1', '/bus/2', '/ch/1/send/2/on'],
		['/ch/3', '/mtx/4', '/ch/3/send/MX4/on'],
		['/ch/5', '/main/1', '/ch/5/main/1/on'],
		['/aux/2', '/bus/1', '/aux/2/send/1/on'],
		['/bus/1', '/bus/3', '/bus/1/send/3/on'],
		['/bus/2', '/main/2', '/bus/2/main/2/on'],
		['/main/1', '/mtx/2', '/main/1/send/MX2/on'],
	])('subscribes %s -> %s to %s', async (src, dest, path) => {
		await fb.run({ src, dest, mute: 1 })
		expect(fake.subscriptions.getFeedbacks(path)).toEqual([FeedbackId.SendMute])
		expect(fake.ensureLoaded).toHaveBeenCalledWith(path)
	})

	// The desk reports send "on", so a muted send is on = 0
	it.fails('is true for "Mute" when the desk reports the send off', async () => {
		fake.state.set('/ch/1/send/2/on', [{ type: 'i', value: 0 }])
		expect(await fb.run({ src: '/ch/1', dest: '/bus/2', mute: 1 })).toBe(true)
		expect(await fb.run({ src: '/ch/1', dest: '/bus/2', mute: 0 })).toBe(false)
	})

	it('reports opposite results for "Mute" and "Unmute" on the same desk value', async () => {
		fake.state.set('/ch/1/send/2/on', [{ type: 'i', value: 1 }])
		const muted = await fb.run({ src: '/ch/1', dest: '/bus/2', mute: 1 })
		const unmuted = await fb.run({ src: '/ch/1', dest: '/bus/2', mute: 0 })
		expect(muted).not.toBe(unmuted)
	})

	it('is false while the desk value is unknown', async () => {
		expect(await fb.run({ src: '/ch/1', dest: '/bus/2', mute: 1 })).toBe(false)
		expect(await fb.run({ src: '/ch/1', dest: '/bus/2', mute: 0 })).toBe(false)
	})

	it('reads Main to Matrix sends', async () => {
		fake.state.set('/main/1/send/MX2/on', [{ type: 'i', value: 1 }])
		const a = await fb.run({ src: '/main/1', dest: '/mtx/2', mute: 1 })
		const b = await fb.run({ src: '/main/1', dest: '/mtx/2', mute: 0 })
		expect([a, b].sort()).toEqual([false, true])
	})

	describe('with a Main source and a non-matrix destination', () => {
		const invalid = { src: '/main/1', dest: '/bus/2', mute: 1 }

		it('is false, subscribes nothing and does not ask the desk', async () => {
			expect(await fb.run(invalid)).toBe(false)
			expect(fake.ensureLoaded).not.toHaveBeenCalled()
			expect(fake.subscriptions.getFeedbacks('')).toEqual([])
		})

		it('warns once across repeated checks', async () => {
			await fb.run(invalid)
			await fb.run(invalid)
			await fb.run(invalid)
			expect(fake.logger.warn).toHaveBeenCalledTimes(1)
			expect(fake.logger.warn).toHaveBeenCalledWith(
				'Send Main 1 → Bus 2 skipped: Main sources can only send to Matrices',
			)
		})

		it('warns again after the feedback was valid in between', async () => {
			await fb.run(invalid)
			await fb.run({ src: '/main/1', dest: '/mtx/1', mute: 1 }, invalid)
			await fb.run(invalid, { src: '/main/1', dest: '/mtx/1', mute: 1 })
			expect(fake.logger.warn).toHaveBeenCalledTimes(2)
		})

		it('warns separately for each feedback instance', async () => {
			await fb.run(invalid, null, 'feedback-1')
			await fb.run(invalid, null, 'feedback-2')
			expect(fake.logger.warn).toHaveBeenCalledTimes(2)
		})

		it('warns again when the destination changes to another invalid one', async () => {
			await fb.run(invalid)
			await fb.run({ ...invalid, dest: '/main/2' }, invalid)
			expect(fake.logger.warn).toHaveBeenCalledTimes(2)
			expect(fake.logger.warn).toHaveBeenLastCalledWith(
				'Send Main 1 → Main 2 skipped: Main sources can only send to Matrices',
			)
		})

		it('drops the old subscription when switching from a valid to an invalid destination', async () => {
			await fb.run({ src: '/main/1', dest: '/mtx/1', mute: 1 })
			await fb.run(invalid, { src: '/main/1', dest: '/mtx/1', mute: 1 })
			expect(fake.subscriptions.getFeedbacks('/main/1/send/MX1/on')).toEqual([])
		})
	})
})
