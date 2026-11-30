import { describe, expect, it } from 'vitest'
import { Easing } from '../easings.js'
import { FadeDurationChoice } from '../choices/fades.js'

const [, algorithmField, curveField] = FadeDurationChoice()
const algorithms = algorithmField.choices.map((c) => c.id as Easing.algorithm)
const curves = curveField.choices.map((c) => c.id as Easing.curve)
const combinations = algorithms.flatMap((a) => curves.map((c) => [a, c] as const))
const samples = [0.1, 0.25, 0.4, 0.5, 0.6, 0.75, 0.9]

describe('easings', () => {
	it.each(combinations)('%s %s starts at 0 and ends at 1', (algorithm, curve) => {
		const ease = Easing.getEasing(algorithm, curve)
		expect(ease(0)).toBeCloseTo(0, 10)
		expect(ease(1)).toBeCloseTo(1, 10)
	})

	it.each(algorithms.filter((a) => a !== 'linear'))('%s has its own curve for every fade type', (algorithm) => {
		const quarter = curves.map((curve) => Easing.getEasing(algorithm, curve)(0.25))
		expect(quarter).not.toContain(0.25)
		expect(new Set(quarter).size).toBe(curves.length)
	})

	it.each(algorithms)('%s ease-out mirrors ease-in', (algorithm) => {
		const easeIn = Easing.getEasing(algorithm, 'ease-in')
		const easeOut = Easing.getEasing(algorithm, 'ease-out')
		for (const k of samples) expect(easeOut(k)).toBeCloseTo(1 - easeIn(1 - k), 10)
	})

	it.each(algorithms)('%s ease-in-out is point-symmetric around the midpoint', (algorithm) => {
		const ease = Easing.getEasing(algorithm, 'ease-in-out')
		for (const k of samples) expect(ease(k) + ease(1 - k)).toBeCloseTo(1, 10)
	})

	it.each([
		['no arguments', undefined, undefined],
		['no curve', 'cubic', undefined],
		['no algorithm', undefined, 'ease-in'],
		['linear with a curve', 'linear', 'ease-out'],
		['an unknown algorithm', 'wobble', 'ease-in'],
	] as const)('is linear with %s', (_name, algorithm, curve) => {
		const ease = Easing.getEasing(algorithm as Easing.algorithm, curve)
		expect(samples.map(ease)).toEqual(samples)
	})
})
