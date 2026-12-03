import type { CompanionActionDefinition } from '@companion-module/base'
import type { SetRequired } from 'type-fest' // eslint-disable-line n/no-missing-import

export type CompanionActionWithCallback = SetRequired<CompanionActionDefinition, 'callback'>

import type { CompanionActionDefinitions } from '@companion-module/base'
import type { InstanceBaseExt } from '../types.js'
import type { WingConfig } from '../config.js'
import * as ActionUtil from './utils.js'
import { num, setter, str } from './factories.js'
import { ConfigurationCommands, Solo } from '../commands/config.js'
import { getIdLabelPair } from '../choices/utils.js'
import {
	getTalkbackOptions,
	getTalkbackModeOptions,
	getTalkbackIndividualOptions,
	getMonitorOptions,
} from '../choices/config.js'
import { WingRack } from '../models/rack.js'
import {
	GetMuteDropdown,
	GetDropdown,
	GetFaderInputField,
	GetOnOffToggleDropdown,
	GetNumberField,
} from '../choices/common.js'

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

export function createConfigurationActions(self: InstanceBaseExt<WingConfig>): CompanionActionDefinitions {
	const send = self.connection!.sendCommand.bind(self.connection)
	const state = self.stateHandler?.state
	if (!state) throw new Error('State handler or state is not available')
	const transitions = self.transitions
	const model = self.model

	const actions: { [id in ConfigActions]: CompanionActionWithCallback | undefined } = {
		////////////////////////////////////////////////////////////////
		// Solo
		////////////////////////////////////////////////////////////////
		[ConfigActions.SetSoloMute]: setter(send, {
			name: 'Set Solo Mute',
			description: 'Set or toggle the mute state of the solo output.',
			options: [GetMuteDropdown('mute', 'Mute', true)],
			path: () => Solo.mute,
			value: num('mute'),
		}),
		[ConfigActions.SetSoloDim]: setter(send, {
			name: 'Set Solo Dim',
			description: 'Set or toggle the dim state of the solo output.',
			options: [GetOnOffToggleDropdown('dim', 'Dim', true)],
			path: () => Solo.dim,
			value: num('dim'),
		}),
		[ConfigActions.SetSoloMono]: setter(send, {
			name: 'Set Solo Mono',
			description: 'Set or toggle the mono state of the solo output.',
			options: [GetOnOffToggleDropdown('mono', 'Mono', true)],
			path: () => Solo.mono,
			value: num('mono'),
		}),
		[ConfigActions.SetSoloLRSwap]: setter(send, {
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
						description:
							'Set the level of a monitor channel. ATTENTION: This command only works on the Rack and Compact Model, due to the full-size Wing having potentiometers as control knobs.',
						options: [GetDropdown('Monitor', 'mon', getMonitorOptions(), '1'), ...GetFaderInputField('level')],
						callback: async (event) => {
							const monitor = ActionUtil.getNumberWithVariables(event, 'mon')
							const level = ActionUtil.getNumberWithVariables(event, 'level')
							const cmd = ConfigurationCommands.MonitorLevel(monitor)
							ActionUtil.runTransition(cmd, 'level', event, state, transitions, level)
						},
					}
				: undefined,
		[ConfigActions.SetMonitorSourceLevel]: {
			name: 'Set Monitor Source Level',
			description: 'Set the source level of a monitor channel (-144 to 10 dB).',
			options: [GetDropdown('Monitor', 'mon', getMonitorOptions(), '1'), ...GetFaderInputField('level')],
			callback: async (event) => {
				const monitor = ActionUtil.getNumberWithVariables(event, 'mon')
				const level = ActionUtil.getNumberWithVariables(event, 'level')
				const cmd = ConfigurationCommands.MonitorSourceLevel(monitor)
				ActionUtil.runTransition(cmd, 'level', event, state, transitions, level)
			},
		},
		[ConfigActions.SetMonitorPflDim]: setter(send, {
			name: 'Set Monitor PFL Dim',
			description: 'Set the PFL dim amount of a monitor channel (0 to 40 dB).',
			options: [
				GetDropdown('Monitor', 'mon', getMonitorOptions(), '1'),
				GetNumberField('Dim [dB]', 'dim', 0, 40, 1, 10),
			],
			path: (event) => ConfigurationCommands.MonitorPflDim(num('mon')(event)),
			value: num('dim'),
			preferFloat: true,
		}),

		////////////////////////////////////////////////////////////////
		// Talkback
		////////////////////////////////////////////////////////////////
		[ConfigActions.TalkbackOn]: setter(send, {
			name: 'Talkback On',
			description: 'Enable or disable the on state of a talkback.',
			options: [GetDropdown('Talkback', 'tb', getTalkbackOptions()), GetOnOffToggleDropdown('solo', 'Solo', true)],
			path: (event) => ConfigurationCommands.TalkbackOn(str('tb')(event)),
			value: num('solo'),
		}),
		[ConfigActions.TalkbackMode]: setter(send, {
			name: 'Talkback Mode',
			description: 'Set the mode of a talkback channel.',
			options: [
				GetDropdown('Talkback', 'tb', getTalkbackOptions()),
				GetDropdown('Mode', 'mode', getTalkbackModeOptions()),
			],
			path: (event) => ConfigurationCommands.TalkbackMode(str('tb')(event)),
			value: str('mode'),
		}),
		[ConfigActions.TalkbackMonitorDim]: setter(send, {
			name: 'Talkback Monitor Dim',
			description: 'Set the the monitor dim amount of a talkback channel.',
			options: [GetDropdown('Talkback', 'tb', getTalkbackOptions()), GetNumberField('Dim [dB]', 'dim', 0, 40, 1, 10)],
			path: (event) => ConfigurationCommands.TalkbackMonitorDim(str('tb')(event)),
			value: num('dim'),
			preferFloat: true,
		}),
		[ConfigActions.TalkbackBusDim]: setter(send, {
			name: 'Talkback Bus Dim',
			description: 'Set the the bus dim amount of a talkback channel.',
			options: [GetDropdown('Talkback', 'tb', getTalkbackOptions()), GetNumberField('Dim [dB]', 'dim', 0, 40, 1, 10)],
			path: (event) => ConfigurationCommands.TalkbackBusDim(str('tb')(event)),
			value: num('dim'),
			preferFloat: true,
		}),
		[ConfigActions.TalkbackAssign]: setter(send, {
			name: 'Talkback Assign',
			description: 'Enable, disable or toggle the assignment of a talkback to a bus, matrix or main.',
			options: [
				GetDropdown('Talkback', 'tb', getTalkbackOptions()),
				GetDropdown('Destination', 'dest', [
					...state.namedChoices.busses,
					...state.namedChoices.matrices,
					...state.namedChoices.mains,
				]),
				GetDropdown('Assign', 'assign', [
					getIdLabelPair('1', 'Assign'),
					getIdLabelPair('0', 'Not Assign'),
					getIdLabelPair('-1', 'Toggle'),
				]),
			],
			path: (event) => {
				const dest = str('dest')(event)
				const cmd = ActionUtil.getTalkbackAssignCommand(str('tb')(event), dest)
				if (cmd === undefined) self.logger?.warn(`${dest || 'No destination'} has no talkback assign, action skipped`)
				return cmd
			},
			value: num('assign'),
		}),
		[ConfigActions.TalkbackIndividualLevels]: setter(send, {
			name: 'Talkback Individual Levels',
			description: 'Enable or disable individual bus and main talkback levels.',
			options: [
				GetDropdown('Talkback', 'tb', getTalkbackOptions()),
				GetDropdown('Mode', 'mode', getTalkbackIndividualOptions()),
			],
			path: (event) => ConfigurationCommands.TalkbackIndividual(str('tb')(event)),
			value: num('mode'),
		}),
	}
	return actions
}
