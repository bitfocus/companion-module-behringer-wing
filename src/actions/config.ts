import { createModuleLogger } from '@companion-module/base'
import type { CompanionActionDefinitions } from '@companion-module/base'
import type { ActionSchema } from '../types.js'
import type { DeskContext } from '../desk-context.js'
import * as ActionUtil from './utils.js'
import { num, setter, str } from './factories.js'
import { ConfigurationCommands, Solo } from '../commands/config.js'
import { getIdLabelPair } from '../choices/utils.js'
import {
	getTalkbackOptions,
	getTalkbackModeOptions,
	getTalkbackIndividualOptions,
	getMonitorOptions,
	getSettableMonitorDropdown,
	SPEAKER_MONITOR,
} from '../choices/config.js'
import { WingRack } from '../models/rack.js'
import {
	GetMuteDropdown,
	GetDropdown,
	GetFaderInputField,
	GetOnOffToggleDropdown,
	GetNumberField,
} from '../choices/common.js'
import type { FadeOptions } from '../choices/fades.js'

const logger = createModuleLogger('Actions')

export enum ConfigActions {
	// Solo
	SetSoloMute = 'set-solo-mute',
	SetSoloDim = 'set-solo-dim',
	SetSoloMono = 'set-solo-mono',
	SetSoloLRSwap = 'set-solo-swap',

	// Monitor
	SetMonitorLevel = 'set-monitor-level',
	SetMonitorSourceLevel = 'set-monitor-source-level',
	SetMonitorPflDim = 'set-monitor-pfl-dim',

	// Talkback
	TalkbackOn = 'talkback-on',
	TalkbackMode = 'talkback-mode',
	TalkbackMonitorDim = 'talkback-monitor-dim',
	TalkbackBusDim = 'talkback-bus-dim',
	TalkbackAssign = 'talkback-destination',
	TalkbackIndividualLevels = 'talkback-individual-levels',
}

type Talkback = { tb: string }
type MonitorLevel = { mon: string; level: number | string } & FadeOptions

export type ConfigActionSchemas = {
	[ConfigActions.SetSoloMute]: ActionSchema<{ mute: string }>
	[ConfigActions.SetSoloDim]: ActionSchema<{ dim: string }>
	[ConfigActions.SetSoloMono]: ActionSchema<{ mono: string }>
	[ConfigActions.SetSoloLRSwap]: ActionSchema<{ swap: string }>
	[ConfigActions.SetMonitorLevel]: ActionSchema<MonitorLevel>
	[ConfigActions.SetMonitorSourceLevel]: ActionSchema<MonitorLevel>
	[ConfigActions.SetMonitorPflDim]: ActionSchema<{ mon: string; dim: number }>
	[ConfigActions.TalkbackOn]: ActionSchema<Talkback & { solo: string }>
	[ConfigActions.TalkbackMode]: ActionSchema<Talkback & { mode: string }>
	[ConfigActions.TalkbackMonitorDim]: ActionSchema<Talkback & { dim: number }>
	[ConfigActions.TalkbackBusDim]: ActionSchema<Talkback & { dim: number }>
	[ConfigActions.TalkbackAssign]: ActionSchema<Talkback & { dest: string; assign: string }>
	[ConfigActions.TalkbackIndividualLevels]: ActionSchema<Talkback & { mode: string }>
}

export function createConfigurationActions(desk: DeskContext): CompanionActionDefinitions<ConfigActionSchemas> {
	const osc = desk.osc
	const namedChoices = desk.state.namedChoices
	const transitions = desk.transitions
	const model = desk.model

	const actions: CompanionActionDefinitions<ConfigActionSchemas> = {
		////////////////////////////////////////////////////////////////
		// Solo
		////////////////////////////////////////////////////////////////
		[ConfigActions.SetSoloMute]: setter(osc, {
			name: 'Set Solo Mute',
			description: 'Set the mute state of the solo output.',
			options: [GetMuteDropdown('mute', 'Mute', true)],
			path: () => Solo.mute,
			value: num('mute'),
		}),
		[ConfigActions.SetSoloDim]: setter(osc, {
			name: 'Set Solo Dim',
			description: 'Set the dim state of the solo output.',
			options: [GetOnOffToggleDropdown('dim', 'Dim', true)],
			path: () => Solo.dim,
			value: num('dim'),
		}),
		[ConfigActions.SetSoloMono]: setter(osc, {
			name: 'Set Solo Mono',
			description: 'Set the mono state of the solo output.',
			options: [GetOnOffToggleDropdown('mono', 'Mono', true)],
			path: () => Solo.mono,
			value: num('mono'),
		}),
		[ConfigActions.SetSoloLRSwap]: setter(osc, {
			name: 'Set Solo LR Swap',
			description: 'Set the left-right channel swap of the solo channel.',
			options: [
				GetDropdown(
					'Swap',
					'swap',
					[getIdLabelPair('1', 'Swap'), getIdLabelPair('0', "Don't Swap"), getIdLabelPair('-1', 'Toggle')],
					'1',
				),
			],
			path: () => Solo.swap,
			value: num('swap'),
		}),
		[ConfigActions.SetMonitorLevel]:
			model == WingRack
				? {
						name: 'Set Monitor Level',
						description: 'Set the speaker level on the WING Rack. A knob on the console sets the phones level.',
						options: [getSettableMonitorDropdown(), ...GetFaderInputField('level')],
						callback: async (event) => {
							const selection = ActionUtil.getStringWithVariables(event, 'mon')
							const monitor = Number(selection)
							if (monitor !== SPEAKER_MONITOR) {
								const reason = monitor === 1 ? 'a knob on the console sets the phones level' : 'no such monitor'
								logger.warn(`Set Monitor Level skipped for monitor "${selection}": ${reason}`)
								return
							}
							const level = ActionUtil.getNumberWithVariables(event, 'level')
							const cmd = ConfigurationCommands.MonitorLevel(monitor)
							ActionUtil.runTransition(cmd, 'level', event, desk.state, transitions, level)
						},
					}
				: undefined,
		[ConfigActions.SetMonitorSourceLevel]: {
			name: 'Set Monitor Source Level',
			description: 'Set the source level of a monitor channel.',
			options: [GetDropdown('Monitor', 'mon', getMonitorOptions(), '1'), ...GetFaderInputField('level')],
			callback: async (event) => {
				const monitor = ActionUtil.getNumberWithVariables(event, 'mon')
				const level = ActionUtil.getNumberWithVariables(event, 'level')
				const cmd = ConfigurationCommands.MonitorSourceLevel(monitor)
				ActionUtil.runTransition(cmd, 'level', event, desk.state, transitions, level)
			},
		},
		[ConfigActions.SetMonitorPflDim]: setter(osc, {
			name: 'Set Monitor PFL Dim',
			description: 'Set the PFL dim amount of a monitor channel.',
			options: [
				GetDropdown('Monitor', 'mon', getMonitorOptions(), '1'),
				GetNumberField('Dim [dB]', 'dim', 0, 40, 1, 10),
			],
			path: (event) => ConfigurationCommands.MonitorPflDim(ActionUtil.getNumberWithVariables(event, 'mon')),
			value: num('dim'),
			float: true,
		}),

		////////////////////////////////////////////////////////////////
		// Talkback
		////////////////////////////////////////////////////////////////
		[ConfigActions.TalkbackOn]: setter(osc, {
			name: 'Talkback On',
			description: 'Set the on state of a talkback.',
			options: [GetDropdown('Talkback', 'tb', getTalkbackOptions()), GetOnOffToggleDropdown('solo', 'Solo', true)],
			path: (event) => ConfigurationCommands.TalkbackOn(ActionUtil.getStringWithVariables(event, 'tb')),
			value: num('solo'),
		}),
		[ConfigActions.TalkbackMode]: setter(osc, {
			name: 'Talkback Mode',
			description: 'Set the mode of a talkback channel.',
			options: [
				GetDropdown('Talkback', 'tb', getTalkbackOptions()),
				GetDropdown('Mode', 'mode', getTalkbackModeOptions()),
			],
			path: (event) => ConfigurationCommands.TalkbackMode(ActionUtil.getStringWithVariables(event, 'tb')),
			value: str('mode'),
		}),
		[ConfigActions.TalkbackMonitorDim]: setter(osc, {
			name: 'Talkback Monitor Dim',
			description: 'Set the the monitor dim amount of a talkback channel.',
			options: [GetDropdown('Talkback', 'tb', getTalkbackOptions()), GetNumberField('Dim [dB]', 'dim', 0, 40, 1, 10)],
			path: (event) => ConfigurationCommands.TalkbackMonitorDim(ActionUtil.getStringWithVariables(event, 'tb')),
			value: num('dim'),
			float: true,
		}),
		[ConfigActions.TalkbackBusDim]: setter(osc, {
			name: 'Talkback Bus Dim',
			description: 'Set the the bus dim amount of a talkback channel.',
			options: [GetDropdown('Talkback', 'tb', getTalkbackOptions()), GetNumberField('Dim [dB]', 'dim', 0, 40, 1, 10)],
			path: (event) => ConfigurationCommands.TalkbackBusDim(ActionUtil.getStringWithVariables(event, 'tb')),
			value: num('dim'),
			float: true,
		}),
		[ConfigActions.TalkbackAssign]: setter(osc, {
			name: 'Talkback Assign',
			description: 'Set the assignment of a talkback to a bus, matrix or main.',
			options: [
				GetDropdown('Talkback', 'tb', getTalkbackOptions()),
				GetDropdown('Destination', 'dest', [...namedChoices.busses, ...namedChoices.matrices, ...namedChoices.mains]),
				GetDropdown('Assign', 'assign', [
					getIdLabelPair('1', 'Assign'),
					getIdLabelPair('0', 'Not Assign'),
					getIdLabelPair('-1', 'Toggle'),
				]),
			],
			path: (event) => {
				const dest = ActionUtil.getStringWithVariables(event, 'dest')
				const cmd = ActionUtil.getTalkbackAssignCommand(ActionUtil.getStringWithVariables(event, 'tb'), dest)
				if (cmd === undefined) logger.warn(`${dest || 'No destination'} has no talkback assign, action skipped`)
				return cmd
			},
			value: num('assign'),
		}),
		[ConfigActions.TalkbackIndividualLevels]: setter(osc, {
			name: 'Talkback Individual Levels',
			description: 'Set whether a talkback uses individual bus and main levels.',
			options: [
				GetDropdown('Talkback', 'tb', getTalkbackOptions()),
				GetDropdown('Mode', 'mode', getTalkbackIndividualOptions()),
			],
			path: (event) => ConfigurationCommands.TalkbackIndividual(ActionUtil.getStringWithVariables(event, 'tb')),
			value: num('mode'),
		}),
	}
	return actions
}
