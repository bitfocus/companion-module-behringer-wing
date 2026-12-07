import { beforeEach, describe, expect, it } from 'vitest'
import { FeedbackId } from '../utils.js'
import { createFakeInstance, type FakeInstance } from '../../__tests__/mock/instance.js'
import { getFeedback, type FeedbackRunner } from './helpers.js'

describe('Send Tap feedback', () => {
	let fake: FakeInstance
	let fb: FeedbackRunner

	beforeEach(() => {
		fake = createFakeInstance()
		fb = getFeedback(fake, FeedbackId.SendTap)
	})

	it('uses the Send Level source and destination fields', () => {
		const level = getFeedback(fake, FeedbackId.SendLevel)
		const fields = (def: FeedbackRunner['definition']) => def.options.filter((o) => o.id === 'src' || o.id === 'dest')
		expect(fields(fb.definition)).toEqual(fields(level.definition))
	})

	// Channel and aux sends to busses and matrices have a mode; all other sends only a pre switch
	it.each([
		['/ch/1', '/bus/2', '/ch/1/send/2/mode'],
		['/ch/3', '/mtx/4', '/ch/3/send/MX4/mode'],
		['/aux/2', '/bus/1', '/aux/2/send/1/mode'],
		['/ch/5', '/main/1', '/ch/5/main/1/pre'],
		['/bus/1', '/bus/3', '/bus/1/send/3/pre'],
		['/bus/1', '/mtx/2', '/bus/1/send/MX2/pre'],
		['/bus/2', '/main/2', '/bus/2/main/2/pre'],
		['/main/1', '/mtx/2', '/main/1/send/MX2/pre'],
	])('subscribes %s -> %s to %s', async (src, dest, path) => {
		await fb.run({ src, dest, tap: 'PRE' })
		expect(fake.subscriptions.getFeedbacks(path)).toEqual([FeedbackId.SendTap])
		expect(fake.ensureLoaded).toHaveBeenCalledWith(path)
	})

	it('matches the mode of a channel send to a bus', async () => {
		fake.state.set('/ch/1/send/2/mode', [{ type: 's', value: 'GRP' }])
		expect(await fb.run({ src: '/ch/1', dest: '/bus/2', tap: 'GRP' })).toBe(true)
		expect(await fb.run({ src: '/ch/1', dest: '/bus/2', tap: 'PRE' })).toBe(false)
		expect(await fb.run({ src: '/ch/1', dest: '/bus/2', tap: 'POST' })).toBe(false)
	})

	it.each([
		[1, 'PRE', true],
		[1, 'POST', false],
		[0, 'PRE', false],
		[0, 'POST', true],
		[0, 'GRP', false],
		[1, 'GRP', false],
	])('reads a pre switch of %s as matching %s: %s', async (pre, tap, expected) => {
		fake.state.set('/bus/1/send/MX2/pre', [{ type: 'i', value: pre }])
		expect(await fb.run({ src: '/bus/1', dest: '/mtx/2', tap })).toBe(expected)
	})

	it('reads a channel send to a main by its pre switch', async () => {
		fake.state.set('/ch/5/main/1/pre', [{ type: 'i', value: 1 }])
		expect(await fb.run({ src: '/ch/5', dest: '/main/1', tap: 'PRE' })).toBe(true)
	})

	it('is false while the desk value is unknown', async () => {
		expect(await fb.run({ src: '/ch/1', dest: '/bus/2', tap: 'POST' })).toBe(false)
		expect(await fb.run({ src: '/bus/1', dest: '/mtx/2', tap: 'POST' })).toBe(false)
	})

	it('is false and warns for a Group tap on a send with only a pre switch', async () => {
		fake.state.set('/bus/1/send/MX2/pre', [{ type: 'i', value: 0 }])
		expect(await fb.run({ src: '/bus/1', dest: '/mtx/2', tap: 'GRP' })).toBe(false)
		expect(fake.logger.warn).toHaveBeenCalledWith(
			'Send Bus 1 → Matrix 2 skipped: it has no Group tap, only Pre or Post',
		)
	})

	describe('with a Main source and a non-matrix destination', () => {
		const invalid = { src: '/main/1', dest: '/bus/2', tap: 'PRE' }

		it('is false, subscribes nothing and does not ask the desk', async () => {
			expect(await fb.run(invalid)).toBe(false)
			expect(fake.ensureLoaded).not.toHaveBeenCalled()
		})

		it('warns once across repeated checks', async () => {
			await fb.run(invalid)
			await fb.run(invalid)
			expect(fake.logger.warn).toHaveBeenCalledTimes(1)
			expect(fake.logger.warn).toHaveBeenCalledWith('Send Main 1 → Bus 2 skipped: no such send')
		})
	})
})
