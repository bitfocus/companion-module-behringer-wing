import { beforeEach, describe, expect, it } from 'vitest'
import { FeedbackId } from '../utils.js'
import { createFakeInstance, type FakeInstance } from '../../__tests__/mock/instance.js'
import { getFeedback, type FeedbackRunner } from './helpers.js'

const ASSIGNABLE = ['/ch/1', '/aux/2', '/bus/3']
const MAINS = ['/main/1', '/main/2', '/main/3', '/main/4']

describe('Main Assign feedback', () => {
	let fake: FakeInstance
	let fb: FeedbackRunner

	beforeEach(() => {
		fake = createFakeInstance()
		fb = getFeedback(fake, FeedbackId.MainAssign)
	})

	const choices = (id: string): string[] => {
		const option = fb.definition.options.find((o) => o.id === id)
		return option && 'choices' in option ? option.choices.map((c) => String(c.id)) : []
	}

	it('offers channels, auxes and buses, and the four mains', () => {
		const strips = choices('sel')
		expect(strips).toContain('/ch/1')
		expect(strips).toContain('/aux/1')
		expect(strips).toContain('/bus/1')
		expect(strips.some((s) => /^\/(mtx|main|dca|mgrp)\//.test(s))).toBe(false)
		expect(choices('main')).toEqual(MAINS)
	})

	// WRP: /ch/N/main/M/on (and the same for aux and bus) is the Main M on switch
	describe.each(ASSIGNABLE)('for %s', (sel) => {
		it.each(MAINS)('follows the desk assignment to %s', async (main) => {
			const path = `${sel}${main}/on`
			fake.state.set(path, [{ type: 'i', value: 1 }])
			expect(await fb.run({ sel, main })).toBe(true)
			fake.state.set(path, [{ type: 'i', value: 0 }])
			expect(await fb.run({ sel, main })).toBe(false)
			expect(fake.subscriptions.getFeedbacks(path)).toEqual([FeedbackId.MainAssign])
			expect(fake.ensureLoaded).toHaveBeenCalledWith(path)
		})
	})

	it('is false while the desk value is unknown', async () => {
		expect(await fb.run({ sel: '/ch/1', main: '/main/1' })).toBe(false)
	})

	it('moves the subscription when the main changes', async () => {
		await fb.run({ sel: '/ch/1', main: '/main/1' })
		await fb.run({ sel: '/ch/1', main: '/main/2' }, { sel: '/ch/1', main: '/main/1' })
		expect(fake.subscriptions.getFeedbacks('/ch/1/main/1/on')).toEqual([])
		expect(fake.subscriptions.getFeedbacks('/ch/1/main/2/on')).toEqual([FeedbackId.MainAssign])
	})

	describe.each(['/mtx/1', '/main/1', '/dca/1'])('with %s from an expression', (sel) => {
		it('is false, subscribes nothing and warns once', async () => {
			await fb.run({ sel, main: '/main/1' })
			await fb.run({ sel, main: '/main/1' })
			expect(await fb.run({ sel, main: '/main/1' })).toBe(false)
			expect(fake.ensureLoaded).not.toHaveBeenCalled()
			expect(fake.logger.warn).toHaveBeenCalledTimes(1)
			expect(fake.logger.warn).toHaveBeenCalledWith(
				`Main Assign ${sel} → /main/1 skipped: only channels, auxes and buses can be assigned to mains 1 to 4`,
			)
		})
	})

	it('warns again after a valid strip was selected in between', async () => {
		await fb.run({ sel: '/mtx/1', main: '/main/1' })
		await fb.run({ sel: '/ch/1', main: '/main/1' })
		await fb.run({ sel: '/mtx/1', main: '/main/1' })
		expect(fake.logger.warn).toHaveBeenCalledTimes(2)
	})
})
