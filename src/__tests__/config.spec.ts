import { describe, expect, it } from 'vitest'
import { GetConfigFields, consolePort, loadedVariableGroups, meterKinds, meterPort } from '../config.js'
import { getDeskModel } from '../models/index.js'
import { WingFull } from '../models/full.js'
import type { WingModel } from '../models/types.js'

function fields(config = {}) {
	return GetConfigFields({ host: '192.168.1.10', ...config })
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

	describe('protocol', () => {
		it('is a choice of OSC or Native, defaulting to OSC', () => {
			const field = all.find((f) => f.id === 'protocol')
			expect(field).toMatchObject({
				type: 'dropdown',
				label: 'Protocol',
				choices: [
					{ id: 'osc', label: 'OSC' },
					{ id: 'native', label: 'Native' },
				],
				default: 'osc',
			})
		})

		it('replaces the native trial checkbox', () => {
			expect(all.find((f) => f.id === 'nativeTrial')).toBeUndefined()
		})

		it.each([
			'subscriptionInterval',
			'prefetchVariablesOnStartup',
			'startupVariableRequestChunkSize',
			'startupVariableRequestChunkWait',
			'osc-forwarding-info',
			'enableOscForwarding',
			'oscForwardingHost',
			'oscForwardingPort',
		])('hides %s while the protocol is native', (id) => {
			expect(all.find((f) => f.id === id)?.isVisibleExpression).toContain(`$(options:protocol) != 'native'`)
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
		expect(
			loadedVariableGroups({ disableMeterVariables: true, skippedVariableGroups: ['channel-sends', 'usb', 'gpio'] }),
		).toEqual(['aux-sends', 'bus-sends', 'main-sends', 'talkback', 'wlive', 'show-control'])
	})

	it('loads nothing optional when every group is skipped', () => {
		expect(
			loadedVariableGroups({
				disableMeterVariables: true,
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

	it('loads the meter groups listed unless meter variables are off', () => {
		expect(loadedVariableGroups({ meterGroups: [] })).not.toContain('meters-ch')
		expect(loadedVariableGroups({ disableMeterVariables: true, meterGroups: ['meters-ch'] })).not.toContain('meters-ch')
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

	it('loads every group when the values are missing, so configs need no upgrade', () => {
		expect(loadedVariableGroups({})).toHaveLength(14)
		expect(loadedVariableGroups({})).toContain('meters-mtx')
		expect(loadedVariableGroups({ skippedVariableGroups: [] })).toHaveLength(14)
		expect(loadedVariableGroups({ disableMeterVariables: true })).toHaveLength(9)
	})
})

describe('meter fields', () => {
	const all = fields()
	const ids = all.map((f) => f.id)
	const field = (id: string) => all.find((f) => f.id === id)

	it('has a Turn off meter variables checkbox in the advanced options, off by default', () => {
		expect(field('disableMeterVariables')).toMatchObject({
			type: 'checkbox',
			label: 'Turn off meter variables',
			default: false,
			isVisibleExpression: `$(options:show-advanced-options) == true`,
		})
		expect(field('disableMeterVariables')?.tooltip).toMatch(/extra network connection/)
		expect(ids.indexOf('disableMeterVariables')).toBe(ids.indexOf('skippedVariableGroups') + 1)
	})

	it('offers the meter groups in the advanced options unless meter variables are off, all selected by default', () => {
		const meters = field('meterGroups')
		expect(meters).toMatchObject({
			type: 'multidropdown',
			label: 'Meter Groups',
			default: ['meters-ch', 'meters-aux', 'meters-bus', 'meters-main', 'meters-mtx'],
			isVisibleExpression: `$(options:show-advanced-options) == true && $(options:disableMeterVariables) != true`,
		})
		expect(meters?.type === 'multidropdown' && meters.choices).toEqual([
			{ id: 'meters-ch', label: 'Channel meters' },
			{ id: 'meters-aux', label: 'Aux meters' },
			{ id: 'meters-bus', label: 'Bus meters' },
			{ id: 'meters-main', label: 'Main meters' },
			{ id: 'meters-mtx', label: 'Matrix meters' },
		])
		expect(ids.indexOf('meterGroups')).toBe(ids.indexOf('disableMeterVariables') + 1)
	})

	it('has a meter update rate next to the other update rates, from 50 to 1000 ms, 10 updates/sec by default', () => {
		expect(field('meterUpdateRate')).toMatchObject({
			type: 'number',
			min: 50,
			max: 1000,
			default: 100,
			isVisibleExpression: `$(options:disableMeterVariables) != true`,
		})
		expect(field('meterUpdateRate')?.label).toBe('Meter Update Rate (10 updates/sec)')
		expect(fields({ meterUpdateRate: 250 }).find((f) => f.id === 'meterUpdateRate')?.label).toContain('4 updates/sec')
		expect(ids.indexOf('meterUpdateRate')).toBe(ids.indexOf('variableUpdateRate') + 1)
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

	it('gives none when meter variables are off or no meter group is selected', () => {
		expect(meterKinds({ disableMeterVariables: true })).toEqual([])
		expect(meterKinds({ disableMeterVariables: true, meterGroups: ['meters-ch'] })).toEqual([])
		expect(meterKinds({ meterGroups: [] })).toEqual([])
	})

	it('gives every kind when the values are missing, as for a config saved before meters existed', () => {
		expect(meterKinds({})).toEqual(['ch', 'aux', 'bus', 'main', 'mtx'])
		expect(meterKinds({ disableMeterVariables: false })).toEqual(['ch', 'aux', 'bus', 'main', 'mtx'])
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
