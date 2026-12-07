import { beforeEach, describe, expect, it } from 'vitest'
import { FeedbackId } from '../utils.js'
import { createFakeInstance, type FakeInstance } from '../../__tests__/mock/instance.js'
import { getFeedback, type FeedbackRunner } from './helpers.js'

describe('Solo feedback', () => {
	let fake: FakeInstance
	let fb: FeedbackRunner

	beforeEach(() => {
		fake = createFakeInstance()
		fb = getFeedback(fake, FeedbackId.Solo)
	})

	it.each([
		['/ch/1', '/ch/1/$solo'],
		['/aux/2', '/aux/2/$solo'],
		['/bus/3', '/bus/3/$solo'],
		['/mtx/4', '/mtx/4/$solo'],
		['/main/1', '/main/1/$solo'],
		['/dca/5', '/dca/5/$solo'],
	])('reads the solo state of %s from %s', async (sel, path) => {
		fake.state.set(path, [{ type: 'i', value: 1 }])
		expect(await fb.run({ sel, solo: 1 })).toBe(true)
		expect(await fb.run({ sel, solo: 0 })).toBe(false)
	})

	it('is false for a single strip while the desk value is unknown', async () => {
		expect(await fb.run({ sel: '/ch/1', solo: 0 })).toBe(false)
	})

	it('"any" subscribes to every channel, aux, bus, matrix, main and DCA', async () => {
		await fb.run({ sel: 'any', solo: 1 })
		expect(fake.ensureLoaded).toHaveBeenCalledTimes(40 + 8 + 16 + 8 + 4 + 16)
		expect(fake.feedbackPaths.getFeedbacks('/ch/40/$solo')).toEqual([FeedbackId.Solo])
		expect(fake.feedbackPaths.getFeedbacks('/dca/16/$solo')).toEqual([FeedbackId.Solo])
	})

	it('"any" is true when one strip matches', async () => {
		expect(await fb.run({ sel: 'any', solo: 1 })).toBe(false)
		fake.state.set('/bus/7/$solo', [{ type: 'i', value: 1 }])
		expect(await fb.run({ sel: 'any', solo: 1 })).toBe(true)
	})

	it('"all" is true only when every strip matches', async () => {
		const strips = [
			...Array.from({ length: 40 }, (_, i) => `/ch/${i + 1}`),
			...Array.from({ length: 8 }, (_, i) => `/aux/${i + 1}`),
			...Array.from({ length: 16 }, (_, i) => `/bus/${i + 1}`),
			...Array.from({ length: 8 }, (_, i) => `/mtx/${i + 1}`),
			...Array.from({ length: 4 }, (_, i) => `/main/${i + 1}`),
			...Array.from({ length: 16 }, (_, i) => `/dca/${i + 1}`),
		]
		for (const s of strips) fake.state.set(`${s}/$solo`, [{ type: 'i', value: 0 }])
		expect(await fb.run({ sel: 'all', solo: 0 })).toBe(true)

		fake.state.set('/main/4/$solo', [{ type: 'i', value: 1 }])
		expect(await fb.run({ sel: 'all', solo: 0 })).toBe(false)
	})

	it('switching from "any" to one strip drops the other feedback paths', async () => {
		await fb.run({ sel: 'any', solo: 1 })
		await fb.run({ sel: '/ch/2', solo: 1 }, { sel: 'any', solo: 1 })
		expect(fake.feedbackPaths.getFeedbacks('/ch/1/$solo')).toEqual([])
		expect(fake.feedbackPaths.getFeedbacks('/ch/2/$solo')).toEqual([FeedbackId.Solo])
	})
})

describe('Insert On feedback', () => {
	let fake: FakeInstance
	let fb: FeedbackRunner

	beforeEach(() => {
		fake = createFakeInstance()
		fb = getFeedback(fake, FeedbackId.InsertOn)
	})

	const set = (path: string, value: number) => fake.state.set(path, [{ type: 'i', value }])

	it('subscribes to the pre- and post-insert of the strip', async () => {
		await fb.run({ insert: 'pre', sel: '/ch/3', on: 1 })
		expect(fake.feedbackPaths.getFeedbacks('/ch/3/preins/on')).toEqual([FeedbackId.InsertOn])
		expect(fake.feedbackPaths.getFeedbacks('/ch/3/postins/on')).toEqual([FeedbackId.InsertOn])
	})

	it.each([
		['pre', 1, 0, true],
		['pre', 0, 1, false],
		['post', 0, 1, true],
		['post', 1, 0, false],
		['both', 1, 1, true],
		['both', 1, 0, false],
		['either', 0, 1, true],
		['either', 0, 0, false],
	])('"%s" with pre=%i post=%i is %s for On', async (insert, pre, post, expected) => {
		set('/bus/2/preins/on', pre)
		set('/bus/2/postins/on', post)
		expect(await fb.run({ insert, sel: '/bus/2', on: 1 })).toBe(expected)
	})

	it('treats an unknown insert state as off', async () => {
		expect(await fb.run({ insert: 'both', sel: '/ch/1', on: 0 })).toBe(true)
		expect(await fb.run({ insert: 'either', sel: '/ch/1', on: 1 })).toBe(false)
	})

	it('reads the main inserts', async () => {
		set('/main/1/preins/on', 1)
		expect(await fb.run({ insert: 'pre', sel: '/main/1', on: 1 })).toBe(true)
	})

	// Auxes have no post-insert, so there is no second path to watch
	it('does not subscribe or request an empty path for an aux', async () => {
		await fb.run({ insert: 'pre', sel: '/aux/1', on: 1 })
		expect(fake.ensureLoaded).toHaveBeenCalledWith('/aux/1/preins/on')
		expect(fake.ensureLoaded).not.toHaveBeenCalledWith('')
		expect(fake.feedbackPaths.getFeedbacks('')).toEqual([])
	})

	it('treats the missing aux post-insert as off', async () => {
		set('/aux/1/preins/on', 1)
		expect(await fb.run({ insert: 'pre', sel: '/aux/1', on: 1 })).toBe(true)
		expect(await fb.run({ insert: 'post', sel: '/aux/1', on: 0 })).toBe(true)
		expect(await fb.run({ insert: 'both', sel: '/aux/1', on: 1 })).toBe(false)
		expect(await fb.run({ insert: 'either', sel: '/aux/1', on: 1 })).toBe(true)
	})
})
