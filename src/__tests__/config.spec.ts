import { describe, expect, it } from 'vitest'
import { createFakeInstance } from './mock/instance.js'
import { GetConfigFields, consolePort, loadedVariableGroups, meterKinds, meterPort } from '../config.js'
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

	it('loads an opt-in meter group only when it is listed in the meter groups', () => {
		expect(loadedVariableGroups({})).not.toContain('meters-ch')
		expect(loadedVariableGroups({ meterGroups: [] })).not.toContain('meters-ch')
		expect(loadedVariableGroups({ meterGroups: ['meters-ch'] })).toContain('meters-ch')
		expect(loadedVariableGroups({ meterGroups: ['meters-ch'], skippedVariableGroups: ['gpio'] })).toEqual([
			'channel-sends',
			'aux-sends',
			'bus-sends',
			'main-sends',
			'talkback',
			'usb',
			'wlive',
			'show-control',
			'meters-ch',
		])
	})

	it('loads every group when the value is missing, so configs need no upgrade', () => {
		expect(loadedVariableGroups({})).toHaveLength(9)
		expect(loadedVariableGroups({ skippedVariableGroups: [] })).toHaveLength(9)
	})
})

describe('meter fields', () => {
	const all = fields()
	const ids = all.map((f) => f.id)
	const field = (id: string) => all.find((f) => f.id === id)

	it('offers the meter groups in the main section, none selected by default', () => {
		const meters = field('meterGroups')
		expect(meters).toMatchObject({ type: 'multidropdown', label: 'Meters', default: [] })
		expect(meters?.isVisibleExpression).toBeUndefined()
		expect(meters?.type === 'multidropdown' && meters.choices).toEqual([
			{ id: 'meters-ch', label: 'Channel meters' },
			{ id: 'meters-aux', label: 'Aux meters' },
			{ id: 'meters-bus', label: 'Bus meters' },
			{ id: 'meters-main', label: 'Main meters' },
			{ id: 'meters-mtx', label: 'Matrix meters' },
		])
		expect(meters?.tooltip).toMatch(/extra network connection/)
		expect(ids.indexOf('meterGroups')).toBe(ids.indexOf('prefetchVariablesOnStartup') + 1)
	})

	it('has a meter update rate from 50 to 1000 ms, 10 updates/sec by default', () => {
		expect(field('meterUpdateRate')).toMatchObject({ type: 'number', min: 50, max: 1000, default: 100 })
		expect(field('meterUpdateRate')?.label).toBe('Meter Update Rate (10 updates/sec)')
		expect(fields({ meterUpdateRate: 250 }).find((f) => f.id === 'meterUpdateRate')?.label).toContain('4 updates/sec')
		expect(ids.indexOf('meterUpdateRate')).toBe(ids.indexOf('meterGroups') + 1)
	})

	it('has an advanced meter port next to the console port, defaulting to 2222', () => {
		const port = field('meterPort')
		expect(port).toMatchObject({
			type: 'number',
			label: 'Console Meter Port',
			min: 1,
			max: 65535,
			default: 2222,
			isVisibleExpression: `$(options:show-advanced-options) == true`,
		})
		expect(port?.tooltip).toMatch(/2222/)
		expect(port?.tooltip).toMatch(/Emulator/)
		expect(ids.indexOf('meterPort')).toBe(ids.indexOf('consolePort') + 1)
	})
})

describe('meterKinds', () => {
	it('gives the strip kinds of the enabled meter groups', () => {
		expect(meterKinds({ meterGroups: ['meters-ch'] })).toEqual(['ch'])
	})

	it('gives the kinds in group order, whatever order they were picked in', () => {
		expect(meterKinds({ meterGroups: ['meters-mtx', 'meters-aux', 'meters-ch', 'meters-main', 'meters-bus'] })).toEqual(
			['ch', 'aux', 'bus', 'main', 'mtx'],
		)
	})

	it('gives none when no meter group is enabled or the value is missing', () => {
		expect(meterKinds({ meterGroups: [] })).toEqual([])
		expect(meterKinds({})).toEqual([])
	})
})

describe('meterPort', () => {
	it('uses the configured port and falls back to 2222', () => {
		expect(meterPort({ meterPort: 45678 })).toBe(45678)
		expect(meterPort({})).toBe(2222)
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
