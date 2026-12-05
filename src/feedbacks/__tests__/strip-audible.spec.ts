import { beforeEach, describe, expect, it } from 'vitest'
import { FeedbackId } from '../utils.js'
import { createFakeInstance, type FakeInstance } from '../../__tests__/mock/instance.js'
import { getFeedback, type FeedbackRunner } from './helpers.js'

// WRP p.45: $mute is 0 unmuted, 1 muted by the strip itself, 2 muted by a DCA or mute group;
// $fdr is the fader level as affected by DCA. The console follows DCA and mute group membership itself.
const audible = (fake: FakeInstance, sel: string, main = '/main/1') => {
	fake.state.set(`${sel}/$mute`, [{ type: 'i', value: 0 }])
	fake.state.set(`${sel}/$fdr`, [{ type: 'f', value: -10 }])
	fake.state.set(`${sel}${main}/on`, [{ type: 'i', value: 1 }])
}

describe('Strip Audible feedback', () => {
	let fake: FakeInstance
	let fb: FeedbackRunner

	beforeEach(() => {
		fake = createFakeInstance()
		fb = getFeedback(fake, FeedbackId.StripAudible)
	})

	it('is true while the strip is unmuted, its fader is up and it is assigned to the main', async () => {
		audible(fake, '/ch/1')
		expect(await fb.run({ sel: '/ch/1', main: '/main/1', invert: false })).toBe(true)
	})

	describe.each(['/ch/1', '/aux/2', '/bus/3'])('for %s', (sel) => {
		const options = { sel, main: '/main/2', invert: false }

		it.each([
			['muted directly', '$mute', { type: 'i', value: 1 }],
			['muted by a DCA or mute group', '$mute', { type: 'i', value: 2 }],
			['at -oo', '$fdr', { type: 's', value: '-oo' }],
			['at -144 dB after its DCA', '$fdr', { type: 'f', value: -144 }],
			['not assigned to the main', 'main/2/on', { type: 'i', value: 0 }],
		] as const)('is not audible while %s', async (_, leaf, arg) => {
			audible(fake, sel, '/main/2')
			expect(await fb.run(options)).toBe(true)
			fake.state.set(`${sel}/${leaf}`, [arg])
			expect(await fb.run(options)).toBe(false)
			expect(await fb.run({ ...options, invert: true })).toBe(true)
		})

		it('subscribes to and requests the mute, fader and assign paths', async () => {
			await fb.run(options)
			for (const path of [`${sel}/$mute`, `${sel}/$fdr`, `${sel}/main/2/on`]) {
				expect(fake.subscriptions.getFeedbacks(path)).toEqual([FeedbackId.StripAudible])
				expect(fake.ensureLoaded).toHaveBeenCalledWith(path)
			}
		})
	})

	it('is not audible when several conditions fail, and audible again once all are cleared', async () => {
		const options = { sel: '/ch/1', main: '/main/1', invert: false }
		audible(fake, '/ch/1')
		fake.state.set('/ch/1/$mute', [{ type: 'i', value: 2 }])
		fake.state.set('/ch/1/$fdr', [{ type: 's', value: '-oo' }])
		fake.state.set('/ch/1/main/1/on', [{ type: 'i', value: 0 }])
		expect(await fb.run(options)).toBe(false)
		fake.state.set('/ch/1/$mute', [{ type: 'i', value: 0 }])
		expect(await fb.run(options)).toBe(false)
		fake.state.set('/ch/1/$fdr', [{ type: 'f', value: -60 }])
		expect(await fb.run(options)).toBe(false)
		fake.state.set('/ch/1/main/1/on', [{ type: 'i', value: 1 }])
		expect(await fb.run(options)).toBe(true)
	})

	it('reads the chosen main only', async () => {
		audible(fake, '/ch/1', '/main/1')
		fake.state.set('/ch/1/main/2/on', [{ type: 'i', value: 0 }])
		expect(await fb.run({ sel: '/ch/1', main: '/main/2', invert: false })).toBe(false)
	})

	it('is false either way while a desk value is unknown', async () => {
		fake.state.set('/ch/1/$mute', [{ type: 'i', value: 0 }])
		fake.state.set('/ch/1/main/1/on', [{ type: 'i', value: 1 }])
		expect(await fb.run({ sel: '/ch/1', main: '/main/1', invert: false })).toBe(false)
		expect(await fb.run({ sel: '/ch/1', main: '/main/1', invert: true })).toBe(false)
	})

	it('moves the subscriptions when the strip changes', async () => {
		await fb.run({ sel: '/ch/1', main: '/main/1', invert: false })
		await fb.run({ sel: '/ch/2', main: '/main/1', invert: false }, { sel: '/ch/1', main: '/main/1', invert: false })
		expect(fake.subscriptions.getFeedbacks('/ch/1/$mute')).toEqual([])
		expect(fake.subscriptions.getFeedbacks('/ch/1/$fdr')).toEqual([])
		expect(fake.subscriptions.getFeedbacks('/ch/1/main/1/on')).toEqual([])
		expect(fake.subscriptions.getFeedbacks('/ch/2/$mute')).toEqual([FeedbackId.StripAudible])
	})

	describe.each(['/mtx/1', '/main/1', '/dca/1'])('with %s from an expression', (sel) => {
		it('is false, subscribes nothing and warns once', async () => {
			await fb.run({ sel, main: '/main/1', invert: true })
			expect(await fb.run({ sel, main: '/main/1', invert: true })).toBe(false)
			expect(fake.ensureLoaded).not.toHaveBeenCalled()
			expect(fake.logger.warn).toHaveBeenCalledTimes(1)
			expect(fake.logger.warn).toHaveBeenCalledWith(
				`Strip Audible ${sel} → /main/1 skipped: only channels, auxes and buses can be assigned to mains 1 to 4`,
			)
		})
	})
})
