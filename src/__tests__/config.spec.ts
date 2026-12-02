import { describe, expect, it } from 'vitest'
import { createFakeInstance } from './mock/instance.js'
import { GetConfigFields, consolePort, loadedVariableGroups } from '../config.js'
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

	describe('console port', () => {
		const field = all.find((f) => f.id === 'consolePort')

		it('is an advanced number field from 1 to 65535 defaulting to 2223', () => {
			expect(field).toMatchObject({
				type: 'number',
				label: 'Console Port',
				min: 1,
				max: 65535,
				default: 2223,
				isVisibleExpression: `$(options:show-advanced-options) == true`,
			})
		})

		it('sits right after Subscription Interval', () => {
			const ids = all.map((f) => f.id)
			expect(ids.indexOf('consolePort')).toBe(ids.indexOf('subscriptionInterval') + 1)
		})

		it('explains that the WING always uses 2223 and the setting is for the Emulator', () => {
			expect(field?.tooltip).toMatch(/2223/)
			expect(field?.tooltip).toMatch(/Emulator/)
		})
	})

	describe('variable groups to skip', () => {
		const field = all.find((f) => f.id === 'skippedVariableGroups')
		const allGroups = [
			'channel-sends',
			'aux-sends',
			'bus-sends',
			'main-sends',
			'talkback',
			'usb',
			'wlive',
			'show-control',
			'gpio',
		]

		it('is an advanced multi-select of every group, none selected by default', () => {
			expect(field).toMatchObject({
				type: 'multidropdown',
				label: 'Variable groups to skip',
				default: [],
				isVisibleExpression: `$(options:show-advanced-options) == true`,
			})
			expect(field?.type === 'multidropdown' && field.choices.map((c) => c.id)).toEqual(allGroups)
		})

		it('sits right after the variable request fields', () => {
			const ids = all.map((f) => f.id)
			expect(ids.indexOf('skippedVariableGroups')).toBe(ids.indexOf('startupVariableRequestChunkWait') + 1)
		})
	})
})

describe('loadedVariableGroups', () => {
	it('loads every group except the skipped ones', () => {
		expect(loadedVariableGroups({ skippedVariableGroups: ['channel-sends', 'usb', 'gpio'] })).toEqual([
			'aux-sends',
			'bus-sends',
			'main-sends',
			'talkback',
			'wlive',
			'show-control',
		])
	})

	it('loads nothing optional when every group is skipped', () => {
		expect(
			loadedVariableGroups({
				skippedVariableGroups: [
					'channel-sends',
					'aux-sends',
					'bus-sends',
					'main-sends',
					'talkback',
					'usb',
					'wlive',
					'show-control',
					'gpio',
				],
			}),
		).toEqual([])
	})

	it('loads every group when the value is missing, so configs need no upgrade', () => {
		expect(loadedVariableGroups({})).toHaveLength(9)
		expect(loadedVariableGroups({ skippedVariableGroups: [] })).toHaveLength(9)
	})
})

describe('consolePort', () => {
	it('uses the configured port', () => {
		expect(consolePort({ consolePort: 45678 })).toBe(45678)
	})

	it('falls back to 2223 when unset', () => {
		expect(consolePort({})).toBe(2223)
	})
})
