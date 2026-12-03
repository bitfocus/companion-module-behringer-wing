import { beforeEach, describe, expect, it } from 'vitest'
import { FeedbackId } from '../utils.js'
import { oscValueMatches } from '../osc.js'
import { createFakeInstance, type FakeInstance } from '../../__tests__/mock/instance.js'
import { getFeedback } from './helpers.js'

describe('oscValueMatches', () => {
	const fader = { number: -3, text: '-3.0' }

	it.each([
		['eq', '-3', true],
		['eq', '-3.0', true],
		['eq', '-2', false],
		['ne', '-2', true],
		['ne', '-3', false],
		['lt', '-2', true],
		['lt', '-3', false],
		['le', '-3', true],
		['le', '-4', false],
		['gt', '-4', true],
		['gt', '-3', false],
		['ge', '-3', true],
		['ge', '-2', false],
	])('compares the number with %s %s: %s', (comparison, entered, expected) => {
		expect(oscValueMatches(fader, comparison, entered)).toBe(expected)
	})

	it('treats a float32 rounding of the entered number as equal', () => {
		expect(oscValueMatches({ number: Math.fround(0.1) }, 'eq', '0.1')).toBe(true)
		expect(oscValueMatches({ number: Math.fround(0.1) }, 'gt', '0.1')).toBe(false)
	})

	it('compares a non-numeric value to the text', () => {
		const name = { text: 'Kick In' }
		expect(oscValueMatches(name, 'eq', 'Kick In')).toBe(true)
		expect(oscValueMatches(name, 'eq', 'Snare')).toBe(false)
		expect(oscValueMatches(name, 'ne', 'Snare')).toBe(true)
		expect(oscValueMatches(name, 'ne', 'Kick In')).toBe(false)
		expect(oscValueMatches(name, 'contains', 'Kick')).toBe(true)
		expect(oscValueMatches(name, 'contains', 'Snare')).toBe(false)
	})

	it('compares a non-numeric value to the text of a get reply', () => {
		expect(oscValueMatches({ number: 1, text: 'ON' }, 'eq', 'ON')).toBe(true)
	})

	it('is false for a numeric-only comparison with a text value', () => {
		for (const comparison of ['lt', 'le', 'gt', 'ge']) {
			expect(oscValueMatches({ text: 'Kick' }, comparison, 'Kick')).toBe(false)
		}
	})

	it('is false for a numeric value when only text is stored', () => {
		expect(oscValueMatches({ text: '12.5' }, 'eq', '12.5')).toBe(false)
		expect(oscValueMatches({ text: '12.5' }, 'ne', '3')).toBe(false)
	})

	it('checks contains against the text even for a numeric value', () => {
		expect(oscValueMatches({ number: -3, text: '-3.0' }, 'contains', '3')).toBe(true)
	})

	it('is false for every comparison when no value is stored', () => {
		for (const comparison of ['eq', 'ne', 'lt', 'le', 'gt', 'ge', 'contains']) {
			expect(oscValueMatches({}, comparison, '1')).toBe(false)
			expect(oscValueMatches({}, comparison, 'ON')).toBe(false)
		}
	})
})

describe('OSC feedbacks', () => {
	let fake: FakeInstance

	beforeEach(() => {
		fake = createFakeInstance()
	})

	describe('OSC Value Matches', () => {
		const fader = { path: '/ch/1/fdr', comparison: 'eq', value: '-3' }

		it('subscribes to the path and gets it once', async () => {
			const fb = getFeedback(fake, FeedbackId.OscValueMatches)
			await fb.run(fader)
			await fb.run(fader, fader)

			expect(fake.subscriptions.getFeedbacks('/ch/1/fdr')).toEqual([FeedbackId.OscValueMatches])
			expect(fake.ensureLoaded.mock.calls).toEqual([['/ch/1/fdr']])
		})

		it('gets the new path when the path changes', async () => {
			const fb = getFeedback(fake, FeedbackId.OscValueMatches)
			await fb.run(fader)
			await fb.run({ ...fader, path: '/ch/2/fdr' }, fader)

			expect(fake.subscriptions.getFeedbacks('/ch/1/fdr')).toEqual([])
			expect(fake.ensureLoaded.mock.calls).toEqual([['/ch/1/fdr'], ['/ch/2/fdr']])
		})

		it('follows the stored value', async () => {
			const fb = getFeedback(fake, FeedbackId.OscValueMatches)
			const options = { path: '/ch/1/fdr', comparison: 'gt', value: '-10' }
			expect(await fb.run(options)).toBe(false)

			fake.setDesk('/ch/1/fdr', -3)
			expect(await fb.run(options, options)).toBe(true)
		})

		it('accepts the hash form of a path', async () => {
			const fb = getFeedback(fake, FeedbackId.OscValueMatches)
			await fb.run({ ...fader, path: '/#f50f69f8' })
			expect(fake.ensureLoaded.mock.calls).toEqual([['/#f50f69f8']])
		})

		it.each(['', 'ch/1/fdr', '  '])('ignores the invalid path %j with one warning', async (path) => {
			const fb = getFeedback(fake, FeedbackId.OscValueMatches)
			const options = { ...fader, path }
			expect(await fb.run(options)).toBe(false)
			expect(await fb.run(options, options)).toBe(false)

			expect(fake.ensureLoaded).not.toHaveBeenCalled()
			expect(fake.logger.warn).toHaveBeenCalledOnce()
		})

		it('unsubscribes the path', async () => {
			const fb = getFeedback(fake, FeedbackId.OscValueMatches)
			await fb.run(fader)
			await fb.unsubscribe(fader)
			expect(fake.subscriptions.getFeedbacks('/ch/1/fdr')).toEqual([])
		})
	})

	describe('OSC Value', () => {
		it('returns the number when there is one', async () => {
			fake.state.set('/ch/1/fdr', [
				{ type: 's', value: '-3.0' },
				{ type: 'f', value: 0.68 },
				{ type: 'f', value: -3 },
			])
			const fb = getFeedback(fake, FeedbackId.OscValue)
			expect(await fb.run({ path: '/ch/1/fdr' })).toBe(-3)
			expect(fake.subscriptions.getFeedbacks('/ch/1/fdr')).toEqual([FeedbackId.OscValue])
			expect(fake.ensureLoaded.mock.calls).toEqual([['/ch/1/fdr']])
		})

		it('returns the text when there is no number', async () => {
			fake.setDesk('/ch/1/name', 'Kick')
			expect(await getFeedback(fake, FeedbackId.OscValue).run({ path: '/ch/1/name' })).toBe('Kick')
		})

		it('returns null while nothing is stored or the path is invalid', async () => {
			const fb = getFeedback(fake, FeedbackId.OscValue)
			expect(await fb.run({ path: '/ch/1/fdr' })).toBeNull()
			expect(await fb.run({ path: 'ch/1/fdr' }, null, 'feedback-2')).toBeNull()
		})
	})
})
