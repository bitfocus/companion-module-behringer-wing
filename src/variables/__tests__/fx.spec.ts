import { describe, expect, it } from 'vitest'
import { bpm, getFxVariables } from '../fx.js'
import { variablesByPath } from '../index.js'
import { getDeskModel } from '../../models/index.js'
import { WingModel } from '../../models/types.js'

describe('FX variables', () => {
	const vars = getFxVariables(getDeskModel(WingModel.Full))

	it('defines a model, delay time and tempo for each of the 16 FX slots', () => {
		expect(vars).toHaveLength(16 * 3)
		expect(vars.map((v) => v.variableId).slice(0, 3)).toEqual(['fx1_model', 'fx1_time', 'fx1_bpm'])
		expect(vars.at(-1)?.variableId).toBe('fx16_bpm')
	})

	it('sets the time and the tempo from one delay time reply', () => {
		const tabled = variablesByPath(vars).get('/fx/2/time') ?? []
		expect(tabled.map(({ variableId, format }) => [variableId, format(476.19, 'f')])).toEqual([
			['fx2_time', 476],
			['fx2_bpm', 126],
		])
	})

	it.each([
		[500, 120],
		[1000, 60],
		[333.33, 180],
		[60, 1000],
	])('shows a delay time of %d ms as %d BPM', (ms, expected) => {
		expect(bpm(ms)).toBe(expected)
	})

	it('leaves the tempo empty for a delay time of zero', () => {
		expect(bpm(0)).toBe('')
	})
})
