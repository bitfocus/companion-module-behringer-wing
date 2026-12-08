import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { InstanceStatus } from '@companion-module/base'
import { startEmulator, type Emulator, type LogEntry } from '../../emulator/src/index.ts'
import { startFakeHost, useIntegrationTimers, type FakeHost } from './fake-host.ts'

const UPDATE_RATE_MS = 500

let emulator: Emulator
let host: FakeHost
let log: LogEntry[]

beforeEach(async () => {
	useIntegrationTimers()
	emulator = await startEmulator({
		state: {
			'/ch/40/name': 'Vox',
			'/ch/40/fdr': -5,
			'/ch/40/send/1/lvl': -10,
			'/ch/40/send/1/on': 0,
			'/aux/1/pan': -30,
			'/aux/1/mute': 1,
			'/bus/1/name': 'Drums',
			'/bus/1/fdr': -2,
			'/main/1/fdr': -3,
			'/mtx/1/mute': 1,
			'/dca/16/name': 'Band',
			'/dca/16/fdr': -8,
			'/$syscfg/consolename': 'FOH',
			'/$ctl/lib/$scenes': 'Intro, Verse, Chorus',
			'/$ctl/lib/$actidx': 2,
		},
	})
	log = []
	emulator.onLog((entry) => log.push(entry))
	host = await startFakeHost({
		consolePort: emulator.port,
		config: {
			protocol: 'native',
			meterPort: emulator.nativePort,
			prefetchVariablesOnStartup: true,
			variableUpdateRate: UPDATE_RATE_MS,
		},
	})
	await host.until(() => host.status.status === InstanceStatus.Ok)
})

afterEach(async () => {
	await host.stop()
	await emulator.stop()
	vi.useRealTimers()
})

const nativeReads = (): string[] =>
	log.filter((entry) => entry.address === 'native:read').map((entry) => entry.args[0].value as string)

it('every variable takes its value from the Console Mirror at connect, with no read of its own', async () => {
	await host.until(() => host.variables.dca16_name === 'Band')

	expect(host.variables).toMatchObject({
		ch40_name: 'Vox',
		ch40_level: -5,
		ch40_effective_level: -5,
		ch40_bus1_level: -10,
		ch40_bus1_mute: 1,
		ch40_mute: 0,
		aux1_pan: -30,
		aux1_mute: 1,
		bus1_name: 'Drums',
		bus1_level: -2,
		main1_level: -3,
		main1_effective_level: -3,
		mtx1_mute: 1,
		dca16_level: -8,
	})
	expect(nativeReads().filter((path) => path !== '/$ctl/$stat/selidx')).toEqual([
		'/$syscfg/$firmware',
		'/$syscfg/$serial',
		'/',
	])
})

it('a change at the console updates only the variables of its path, once per Variable Update Rate', async () => {
	await host.until(() => host.variables.dca16_name === 'Band')
	await vi.advanceTimersByTimeAsync(2 * UPDATE_RATE_MS)
	const updates = vi.spyOn(host.instance, 'setVariableValues')

	emulator.edit('/ch/12/pan', '20')
	emulator.edit('/ch/12/pan', '25')
	await vi.advanceTimersByTimeAsync(UPDATE_RATE_MS / 2)
	expect(host.variables.ch12_pan).toBe(0)

	await host.until(() => host.variables.ch12_pan === 25)
	const changed = updates.mock.calls.map(([values]) => Object.keys(values).filter((id) => !id.startsWith('last_msg_')))
	expect(changed).toEqual([['ch12_pan']])
})

it.each([
	{ path: '/ch/40/name', value: 'Lead', variable: 'ch40_name', expected: 'Lead' },
	{ path: '/bus/1/name', value: 'Keys', variable: 'bus1_name', expected: 'Keys' },
	{ path: '/ch/40/send/1/lvl', value: '-4', variable: 'ch40_bus1_level', expected: -4 },
	{ path: '/aux/1/$fdr', value: '-6', variable: 'aux1_effective_level', expected: -6 },
	{ path: '/mtx/1/mute', value: '0', variable: 'mtx1_mute', expected: 0 },
	{ path: '/dca/16/fdr', value: '-1', variable: 'dca16_level', expected: -1 },
])('$variable follows a change of $path at the console', async ({ path, value, variable, expected }) => {
	await host.until(() => host.variables.dca16_name === 'Band')

	emulator.edit(path, value)

	await host.until(() => host.variables[variable] === expected)
})

it('the selected strip variables follow a selection change at the console', async () => {
	await host.until(() => host.variables.sel_index !== undefined)
	const before = host.variables.sel_index

	emulator.edit('/$ctl/$stat/selidx', '9')

	await host.until(() => host.variables.sel_index !== before)
	expect(host.variables.sel_string).toMatch(/^\/ch\/\d+$/)
})

it('the desk and scene name variables fill at connect', async () => {
	await host.until(() => host.variables.desk_name === 'FOH')

	expect(host.variables.desk_ip).toBe('127.0.0.1')
	await host.until(() => host.variables.next_scene_name === 'Chorus')
	expect(host.variables.previous_scene_name).toBe('Intro')
})

it('the scene name variables follow the active scene and the desk name follows a rename', async () => {
	await host.until(() => host.variables.next_scene_name === 'Chorus')

	emulator.edit('/$ctl/lib/$actidx', '3')
	emulator.edit('/$syscfg/consolename', 'Monitors')

	await host.until(() => host.variables.previous_scene_name === 'Verse')
	await host.until(() => host.variables.desk_name === 'Monitors')
})
