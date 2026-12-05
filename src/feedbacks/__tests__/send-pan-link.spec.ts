import { beforeEach, describe, expect, it } from 'vitest'
import { FeedbackId } from '../utils.js'
import { createFakeInstance, type FakeInstance } from '../../__tests__/mock/instance.js'
import { getFeedback } from './helpers.js'

describe.each([
	[FeedbackId.SendPanLink, 'plink', 'link', 'Send Pan Link'],
	[FeedbackId.SendPreAlwaysOn, 'pon', 'pon', 'Send Pre Always On'],
])('%s feedback', (id, leaf, option, label) => {
	let fake: FakeInstance

	beforeEach(() => {
		fake = createFakeInstance()
	})

	it.each([
		['/ch/1', '/bus/2', `/ch/1/send/2/${leaf}`],
		['/aux/8', '/mtx/3', `/aux/8/send/MX3/${leaf}`],
	])('subscribes %s -> %s to %s', async (src, dest, path) => {
		await getFeedback(fake, id).run({ src, dest, [option]: '1' })
		expect(fake.subscriptions.getFeedbacks(path)).toEqual([id])
		expect(fake.ensureLoaded).toHaveBeenCalledWith(path)
	})

	it('matches the value of the send', async () => {
		const fb = getFeedback(fake, id)
		fake.state.set(`/ch/1/send/MX2/${leaf}`, [{ type: 'i', value: 1 }])
		expect(await fb.run({ src: '/ch/1', dest: '/mtx/2', [option]: '1' })).toBe(true)
		expect(await fb.run({ src: '/ch/1', dest: '/mtx/2', [option]: '0' })).toBe(false)
	})

	it('is false while the desk value is unknown', async () => {
		expect(await getFeedback(fake, id).run({ src: '/ch/1', dest: '/bus/2', [option]: '0' })).toBe(false)
	})

	it('is false for a send without it, and warns once across repeated checks', async () => {
		const fb = getFeedback(fake, id)
		const invalid = { src: '/bus/1', dest: '/main/2', [option]: '0' }
		expect(await fb.run(invalid)).toBe(false)
		await fb.run(invalid)
		expect(fake.ensureLoaded).not.toHaveBeenCalled()
		expect(fake.logger.warn).toHaveBeenCalledTimes(1)
		expect(fake.logger.warn).toHaveBeenCalledWith(`${label} skipped: the send from Bus 1 to Main 2 has none`)
	})
})

describe('Send Pan Link feedback', () => {
	it('tells Linked Reversed (2) from Linked', async () => {
		const fake = createFakeInstance()
		const fb = getFeedback(fake, FeedbackId.SendPanLink)
		fake.state.set('/aux/1/send/4/plink', [{ type: 'i', value: 2 }])
		expect(await fb.run({ src: '/aux/1', dest: '/bus/4', link: '2' })).toBe(true)
		expect(await fb.run({ src: '/aux/1', dest: '/bus/4', link: '1' })).toBe(false)
	})
})
