import type { SomeCompanionConfigField } from '@companion-module/base'
import { WingDeviceDetectorInstance } from './handlers/device-detector.js'
import type { MeterKind } from './meters/plan.js'
import { ModelChoices, WingModel } from './models/types.js'
import {
	DefaultVariableGroups,
	MeterGroups,
	VariableGroups,
	type MeterGroup,
	type VariableGroup,
} from './variables/index.js'
// import { ModelChoices, WingModel } from './models/types.js'

export const fadeUpdateRateDefault = 50
export const variableUpdateRateDefault = 100
export const consolePortDefault = 2223
export const meterUpdateRateDefault = 100
export const meterPortDefault = 2222
export const variableRequestChunkSize = { default: 200, min: 100, max: 200 }
export const variableRequestChunkWait = { default: 50, min: 20, max: 100 }

export const DeskTypes = [
	{ id: 'wing', label: 'Wing' },
	{ id: 'compact', label: 'Wing Compact' },
	{ id: 'rack', label: 'Wing Rack' },
]

export type Protocol = 'osc' | 'native'

export type WingConfig = {
	host?: string
	model?: WingModel
	protocol?: Protocol
	fadeUpdateRate?: number
	variableUpdateRate?: number
	/** When enabled, the module will request values for all variables on startup */
	prefetchVariablesOnStartup?: boolean
	startupVariableRequestChunkSize?: number
	startupVariableRequestChunkWait?: number
	/** Variable groups to leave out; unset means none. Opt-in groups are not listed here. */
	skippedVariableGroups?: VariableGroup[]
	disableMeterVariables?: boolean
	/** Meter groups to load unless meter variables are off; unset means the default, an empty list means none */
	meterGroups?: MeterGroup[]
	meterUpdateRate?: number

	// Advanced Option
	requestTimeout?: number
	panicOnLostRequest?: boolean
	subscriptionInterval?: number
	consolePort?: number
	meterPort?: number

	enableOscForwarding?: boolean
	oscForwardingHost?: string
	oscForwardingPort?: number

	/** @deprecated no longer used, Companion's log level controls debug output */
	debugMode?: boolean
	/** @deprecated kept because the v2.2.0 upgrade script writes it */
	statusPollUpdateRate?: number
}

export function consolePort(config: WingConfig): number {
	return config.consolePort ?? consolePortDefault
}

export function meterPort(config: WingConfig): number {
	return config.meterPort ?? meterPortDefault
}

const meterGroupsDefault = MeterGroups.map((g): MeterGroup => g.id)

type MeterConfig = Pick<WingConfig, 'disableMeterVariables' | 'meterGroups'>

function enabledMeterGroups(config: MeterConfig): readonly string[] {
	if (config.disableMeterVariables) return []
	return config.meterGroups ?? meterGroupsDefault
}

export function meterKinds(config: MeterConfig): MeterKind[] {
	const enabled = enabledMeterGroups(config)
	return MeterGroups.filter((g) => enabled.includes(g.id)).map((g) => g.meterKind)
}

/**
 * Variable groups the module defines, fetches and updates.
 * @returns every group not skipped, then the meter groups unless meter variables are off. A missing skip list
 *   skips nothing and a missing meter group list loads the default ones, so configs saved before meters need no
 *   upgrade.
 */
export function loadedVariableGroups(config: Pick<WingConfig, 'skippedVariableGroups'> & MeterConfig): VariableGroup[] {
	const skipped: readonly string[] = config.skippedVariableGroups ?? []
	const optedIn = enabledMeterGroups(config)
	return [
		...DefaultVariableGroups.filter((g) => !skipped.includes(g)),
		...MeterGroups.map((g) => g.id).filter((g) => optedIn.includes(g)),
	]
}

export function GetConfigFields(config: Partial<WingConfig> | undefined): SomeCompanionConfigField[] {
	// Companion drops config fields with duplicate ids
	const spacer = (n: number): SomeCompanionConfigField => ({
		type: 'static-text',
		id: `spacer${n}`,
		width: 12,
		label: '',
		value: '',
	})

	function calcUpdateRate(ms: number): number {
		if (ms > 0) {
			const updatesPerSec = 1000 / ms
			return Number.isInteger(updatesPerSec) ? Math.round(updatesPerSec) : Math.round(updatesPerSec * 100) / 100
		}
		return 0
	}

	return [
		{
			type: 'static-text',
			id: 'info',
			width: 12,
			label: 'Information',
			value:
				'This module works with all Behringer Wing desks. Make sure to have the latest firmware installed. </br>' +
				'You can find the firmware and more information on the <a href="https://www.behringer.com/product.html?modelCode=0603-AEN" target="_blank">official Behringer website</a>',
		},
		spacer(1),
		{
			type: 'dropdown',
			id: 'host',
			label: 'Desk IP',
			width: 6,
			choices: WingDeviceDetectorInstance.listKnown().map((d) => ({
				id: d.address,
				label: `${d.address} (${d.deviceName})`,
			})),
			default: '',
			allowCustom: true,
		},
		{
			type: 'dropdown',
			id: 'model',
			label: 'Desk Type',
			tooltip: 'Select the variant of the desk that is connected. Placed for potential future use.',
			width: 6,
			choices: ModelChoices,
			default: WingModel.Full.toString(),
		},
		{
			type: 'dropdown',
			id: 'protocol',
			label: 'Protocol',
			tooltip:
				'How the module talks to the console. Native holds no OSC subscription, so another OSC application can subscribe, and uses one connection on the Console Meter Port for everything, meters included.',
			width: 6,
			choices: [
				{ id: 'osc', label: 'OSC' },
				{ id: 'native', label: 'Native' },
			],
			default: 'osc',
		},
		spacer(2),
		{
			type: 'static-text',
			id: 'update-rate-info',
			width: 12,
			label: 'Update Rates',
			value:
				'Configure update rates for communication with the console. Update rates are specified in milliseconds (ms).</br>' +
				'Lower values make the module more responsive but may increase system and network load.',
		},
		{
			type: 'number',
			id: 'fadeUpdateRate',
			label: `Fader Update Rate (${calcUpdateRate(config?.fadeUpdateRate ?? fadeUpdateRateDefault)} updates/sec)`,
			tooltip:
				'Update rate of the faders in milliseconds. A lower values makes the transitions smoother but increases system load.',
			width: 6,
			min: 20,
			max: 60000,
			default: fadeUpdateRateDefault,
		},
		{
			type: 'number',
			id: 'variableUpdateRate',
			label: `Variable Update Rate (${calcUpdateRate(config?.variableUpdateRate ?? variableUpdateRateDefault)} updates/sec)`,
			tooltip:
				'Defines how many milliseconds elapse between variable updates. A lower number makes variables more responsive but may decrease system performance.',
			width: 6,
			min: 20,
			max: 60000,
			default: variableUpdateRateDefault,
		},
		{
			type: 'number',
			id: 'meterUpdateRate',
			label: `Meter Update Rate (${calcUpdateRate(config?.meterUpdateRate ?? meterUpdateRateDefault)} updates/sec)`,
			tooltip:
				'The shortest time in milliseconds between two meter variable updates. A lower value makes meters smoother but increases system load.',
			width: 6,
			min: 50,
			max: 1000,
			default: meterUpdateRateDefault,
			isVisibleExpression: `$(options:disableMeterVariables) != true`,
		},
		{
			type: 'checkbox',
			id: 'prefetchVariablesOnStartup',
			label: 'Fetch variables on startup',
			tooltip: 'Request values for all variables when establishing a connection to a desk.',
			width: 6,
			default: true,
			isVisibleExpression: `$(options:protocol) != 'native'`,
		},
		{
			type: 'checkbox',
			id: 'show-advanced-options',
			label: 'Show advanced options',
			tooltip:
				'Show advanced configuration options. There is no guarantee that these options will work in any combination.',
			width: 12,
			default: false,
		},
		spacer(3),
		{
			type: 'number',
			id: 'requestTimeout',
			label: 'Request Timeout (ms)',
			tooltip: 'Time in milliseconds to wait for a response to a sent command before considering it lost.',
			width: 6,
			min: 50,
			max: 10000,
			default: 200,
			isVisibleExpression: `$(options:show-advanced-options) == true`,
		},
		{
			type: 'checkbox',
			id: 'panicOnLostRequest',
			label: 'Panic on lost request',
			tooltip:
				'If enabled, the module will log an error when a sent command does not receive a response within the specified timeframe.',
			width: 6,
			default: false,
			isVisibleExpression: `$(options:show-advanced-options) == true`,
		},
		{
			type: 'number',
			id: 'startupVariableRequestChunkSize',
			label: `Variable Request Chunk`,
			tooltip: 'When are requested in chunks on startup, waiting between each chunk',
			width: 6,
			...variableRequestChunkSize,
			isVisibleExpression: `$(options:show-advanced-options) == true && $(options:protocol) != 'native'`,
		},
		{
			type: 'number',
			id: 'startupVariableRequestChunkWait',
			label: `Variable Request Wait Time (ms)`,
			tooltip: 'When are requested in chunks on startup, waiting between each chunk',
			width: 6,
			...variableRequestChunkWait,
			isVisibleExpression: `$(options:show-advanced-options) == true && $(options:protocol) != 'native'`,
		},
		{
			type: 'multidropdown',
			id: 'skippedVariableGroups',
			label: 'Variable groups to skip',
			tooltip:
				'Groups of variables the module does not create, fetch or update. Skipping groups you do not use makes the variable list faster and reduces traffic with the console. Leave empty to load all variables. Names, levels, mutes and the other basic strip variables are always created.',
			width: 12,
			choices: VariableGroups.filter((g) => !g.optIn).map((g) => ({ id: g.id, label: g.label })),
			default: [],
			isVisibleExpression: `$(options:show-advanced-options) == true`,
		},
		{
			type: 'checkbox',
			id: 'disableMeterVariables',
			label: 'Turn off meter variables',
			tooltip:
				'Create no live meter variables. While meters are in use, the module keeps one extra network connection to the console, besides the OSC connection.',
			width: 6,
			default: false,
			isVisibleExpression: `$(options:show-advanced-options) == true`,
		},
		{
			type: 'multidropdown',
			id: 'meterGroups',
			label: 'Meter Groups',
			tooltip: 'The strip types to create meter variables for.',
			width: 6,
			choices: MeterGroups.map((g) => ({ id: g.id, label: g.label })),
			default: meterGroupsDefault,
			isVisibleExpression: `$(options:show-advanced-options) == true && $(options:disableMeterVariables) != true`,
		},
		{
			type: 'number',
			id: 'subscriptionInterval',
			label: 'Subscription Interval (ms)',
			tooltip: 'Time in milliseconds to wait between subscription requests.',
			width: 6,
			min: 100,
			max: 9999,
			default: 9000,
			isVisibleExpression: `$(options:show-advanced-options) == true && $(options:protocol) != 'native'`,
		},
		{
			type: 'number',
			id: 'consolePort',
			label: 'Console Port',
			tooltip:
				'The WING always uses port 2223. Only change this to connect to the WING Emulator. Console discovery always uses 2223.',
			width: 6,
			min: 1,
			max: 65535,
			default: consolePortDefault,
			isVisibleExpression: `$(options:show-advanced-options) == true`,
		},
		{
			type: 'number',
			id: 'meterPort',
			label: 'Console Meter Port',
			tooltip:
				'The WING always serves meters and the native protocol on port 2222. Only change this to connect to the WING Emulator.',
			width: 6,
			min: 1,
			max: 65535,
			default: meterPortDefault,
			isVisibleExpression: `$(options:show-advanced-options) == true`,
		},
		{
			type: 'static-text',
			id: 'osc-forwarding-info',
			width: 12,
			label: 'OSC Forwarding',
			value:
				'Allows forwarding all received OSC messages to another OSC endpoint. </br>' +
				'This can be useful if you want to use multiple OSC clients that rely on subscription data.',
			isVisibleExpression: `$(options:show-advanced-options) == true && $(options:protocol) != 'native'`,
		},
		{
			type: 'checkbox',
			id: 'enableOscForwarding',
			label: 'Enable OSC Forwarding',
			tooltip: 'Forward all received OSC messages to another OSC endpoint',
			width: 12,
			default: false,
			isVisibleExpression: `$(options:show-advanced-options) == true && $(options:protocol) != 'native'`,
		},
		{
			type: 'textinput',
			id: 'oscForwardingHost',
			label: 'OSC Forwarding Host',
			tooltip: 'IP address or hostname to forward OSC messages to',
			width: 6,
			default: '',
			isVisibleExpression: `$(options:enableOscForwarding) == true && $(options:show-advanced-options) == true && $(options:protocol) != 'native'`,
		},
		{
			type: 'number',
			id: 'oscForwardingPort',
			label: 'OSC Forwarding Port',
			tooltip: 'Port number to forward OSC messages to',
			width: 6,
			min: 1,
			max: 65535,
			default: 2223,
			isVisibleExpression: `$(options:enableOscForwarding) == true && $(options:show-advanced-options) == true && $(options:protocol) != 'native'`,
		},
	]
}
