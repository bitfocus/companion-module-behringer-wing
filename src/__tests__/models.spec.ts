import { describe, expect, it } from 'vitest'
import { getDeskModel } from '../models/index.js'
import { ModelChoices, WingModel } from '../models/types.js'
import { WingFull } from '../models/full.js'

describe('desk models', () => {
	it.each([
		[WingModel.Full, 4],
		[WingModel.Compact, 2],
		[WingModel.Rack, 4],
	])('%s has the strip counts of a WING and %i GPIOs', (id, gpio) => {
		expect(getDeskModel(id)).toMatchObject({
			id,
			channels: 40,
			auxes: 8,
			busses: 16,
			matrices: 8,
			mains: 4,
			dcas: 16,
			mutegroups: 8,
			gpio,
		})
	})

	it('falls back to the full desk when no model is configured', () => {
		expect(getDeskModel(undefined)).toBe(WingFull)
		expect(getDeskModel('unknown' as WingModel)).toBe(WingFull)
	})

	it('offers each model once in the config dropdown, resolving to that model', () => {
		expect(ModelChoices.map((c) => c.id)).toEqual(['full', 'compact', 'rack'])
		for (const choice of ModelChoices) {
			expect(getDeskModel(choice.id as WingModel).id).toBe(choice.id)
		}
	})
})
