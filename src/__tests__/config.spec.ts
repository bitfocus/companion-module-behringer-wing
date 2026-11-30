import { describe, expect, it } from 'vitest'
import { createFakeInstance } from './mock/instance.js'
import { GetConfigFields } from '../config.js'
import { getDeskModel } from '../models/index.js'
import { WingFull } from '../models/full.js'
import type { WingModel } from '../models/types.js'

function fields(config = {}) {
	const fake = createFakeInstance()
	Object.assign(fake.self.config, config)
	return GetConfigFields(fake.self)
}

describe('config fields', () => {
	const all = fields()

	it('use unique ids, since Companion drops duplicates', () => {
		const ids = all.map((f) => f.id)
		expect(new Set(ids).size).toBe(ids.length)
	})

	it.each(all.filter((f) => f.type === 'number').map((f) => [f.id, f] as const))(
		'%s has its default within min and max',
		(_id, field) => {
			expect(field.default).toBeGreaterThanOrEqual(field.min)
			expect(field.default).toBeLessThanOrEqual(field.max)
		},
	)

	it('only make visibility depend on fields that exist', () => {
		const ids = new Set(all.map((f) => f.id))
		const referenced = all.flatMap((f) =>
			[...(f.isVisibleExpression ?? '').matchAll(/\$\(options:([^)]+)\)/g)].map((m) => m[1]),
		)
		expect(referenced.length).toBeGreaterThan(0)
		expect(referenced.filter((id) => !ids.has(id))).toEqual([])
	})

	it('defaults the desk type to the full WING', () => {
		const model = all.find((f) => f.id === 'model')
		expect(model?.type === 'dropdown' && getDeskModel(model.default as WingModel)).toBe(WingFull)
	})

	it('accepts a typed IP for the desk when none was discovered', () => {
		expect(all.find((f) => f.id === 'host')).toMatchObject({ type: 'dropdown', allowCustom: true, default: '' })
	})

	it.each([
		[undefined, '20 updates/sec'],
		[30, '33.33 updates/sec'],
		[1000, '1 updates/sec'],
	])('shows a fader update rate of %s ms as %s', (rate, expected) => {
		const field = fields({ fadeUpdateRate: rate }).find((f) => f.id === 'fadeUpdateRate')
		expect(field?.label).toContain(expected)
	})
})
