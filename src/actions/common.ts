import type { CompanionActionDefinition } from '@companion-module/base'
import type { SetRequired } from 'type-fest' // eslint-disable-line n/no-missing-import

export type CompanionActionWithCallback = SetRequired<CompanionActionDefinition, 'callback'>

import type { CompanionActionDefinitions, CompanionActionInfo } from '@companion-module/base'
import {
	GetDropdown,
	GetColorDropdown,
	getDelayModes,
	getIconChoices,
	GetNumberField,
	GetOnOffToggleDropdown,
	getTextField,
	GetMuteDropdown,
	GetPanoramaSlider,
	GetFaderInputField,
	GetFaderDeltaInputField,
	GetPanoramaDeltaSlider,
	GetSendSourceDestinationFields,
} from '../choices/common.js'
import { runTransition } from './utils.js'
import type { InstanceBaseExt } from '../types.js'
import type { WingConfig } from '../config.js'
import * as ActionUtil from './utils.js'
import { StateUtil } from '../state/index.js'
import { FadeDurationChoice } from '../choices/fades.js'
import { getIdLabelPair } from '../choices/utils.js'
import { getSourceGroupChoices } from '../choices/common.js'
import {
	EqBandChoices,
	EqBandDeltaFields,
	EqBandParameterChoices,
	EqBandRanges,
	EqBandValueFields,
	type EqBandParameter,
} from '../choices/eq.js'

export enum CommonActions {
	// Setup
	SetMainConnection = 'set-main-connection',
	SetAltConnection = 'set-alt-connection',
	SetAutoSourceSwitch = 'set-auto-source-switch',
	SetMainAlt = 'set-main-alt',
	SetScribbleLight = 'set-scribble-light',
	SetScribbleLightColor = 'set-scribble-light-color',
	SetName = 'set-name',
	SetIcon = 'set-icon',
	SetSolo = 'set-solo',
	ClearSolo = 'clear-solo',

	// Gain
	SetGain = 'set-gain',
	StoreGain = 'store-gain',
	RestoreGain = 'restore-gain',
	DeltaGain = 'delta-gain',
	UndoDeltaGain = 'undo-delta-gain',
	//////////// NORMAL
	SetMute = 'set-mute',
	// Fader
	SetFader = 'set-fader',
	StoreFader = 'store-fader',
	RestoreFader = 'restore-fader',
	DeltaFader = 'fader-delta',
	UndoDeltaFader = 'undo-fader-delta',
	// Panorama
	SetPanorama = 'set-panorama',
	StorePanorama = 'store-panorama',
	RestorePanorama = 'restore-panorama',
	DeltaPanorama = 'panorama-delta',
	UndoDeltaPanorama = 'undo-panorama',
	// Delay
	SetDelay = 'set-delay',
	SetDelayAmount = 'set-delay-amount',
	// Gate
	SetGateOn = 'set-gate-on',
	// EQ
	SetEqOn = 'set-eq-on',
	SetEqBand = 'set-eq-band',
	DeltaEqBand = 'delta-eq-band',
	// Dynamics
	SetDynamicsOn = 'set-dynamics-on',

	//////////// SEND
	SetSendMute = 'set-send-mute',
	// Send Fader
	SetSendFader = 'set-send-fader',
	StoreSendFader = 'store-send-fader',
	RestoreSendFader = 'restore-send-fader',
	DeltaSendFader = 'delta-send-fader',
	UndoDeltaSendFader = 'undo-send-fader',
	// Send Panorama
	SetSendPanorama = 'set-send-panorama',
	StoreSendPanorama = 'store-send-panorama',
	RestoreSendPanorama = 'restore-send-panorama',
	DeltaSendPanorama = 'delta-send-panorama',
	UndoDeltaSendPanorama = 'undo-send-panorama',

	// Inserts
	SetInsertOn = 'set-insert-on',
}

export function createCommonActions(self: InstanceBaseExt<WingConfig>): CompanionActionDefinitions {
	const send = self.connection!.sendCommand.bind(self.connection)
	const ensureLoaded = self.stateHandler!.ensureLoaded.bind(self.stateHandler)
	const state = self.stateHandler?.state
	const logger = self.logger
	if (!state) {
		logger?.error('State handler or state is not available for creating common actions')
		throw new Error('State handler or state is not available')
	}
	const transitions = self.transitions

	const allChannels = [
		...state.namedChoices.channels,
		...state.namedChoices.auxes,
		...state.namedChoices.busses,
		...state.namedChoices.matrices,
		...state.namedChoices.mains,
	]

	const allSendSources = [
		...state.namedChoices.channels,
		...state.namedChoices.auxes,
		...state.namedChoices.busses,
		...state.namedChoices.mains,
	]

	const sendDestinations = [...state.namedChoices.busses, ...state.namedChoices.mains, ...state.namedChoices.matrices]

	const skipInvalidSend = (src: string, dest: string): boolean => {
		const warning = ActionUtil.getInvalidSendWarning(src, dest)
		if (warning) logger?.warn(warning)
		return warning !== undefined
	}

	const eqBandTarget = (event: CompanionActionInfo): { cmd: string; parameter: EqBandParameter } | undefined => {
		const sel = ActionUtil.getStringWithVariables(event, 'sel')
		const band = ActionUtil.getStringWithVariables(event, 'band')
		const parameter = ActionUtil.getStringWithVariables(event, 'parameter') as EqBandParameter
		const cmd = ActionUtil.getEqBandCommand(sel, band, parameter)
		if (!cmd) {
			logger?.warn(`EQ band ${band} skipped: ${sel} has no such band`)
			return undefined
		}
		return { cmd, parameter }
	}

	// Held in state as well, so quick repeated adjustments build on each other before the console answers.
	const sendEqBand = async (target: { cmd: string; parameter: EqBandParameter }, value: number): Promise<void> => {
		const { min, max } = EqBandRanges[target.parameter]
		const clamped = Math.min(Math.max(value, min), max)
		state.set(target.cmd, [{ type: 'f', value: clamped }])
		await send(target.cmd, clamped)
	}

	const actions: { [id in CommonActions]: CompanionActionWithCallback | undefined } = {
		////////////////////////////////////////////////////////////////
		// Setup
		/////////////////////////////////////////////////////////////////
		[CommonActions.SetMainConnection]: {
			name: 'Set Channel/Aux Main Connection',
			description: 'Set the index of the main connection of a channel or aux',
			options: [
				GetDropdown('Channel', 'channel', [...state.namedChoices.channels, ...state.namedChoices.auxes]),
				GetDropdown('Group', 'group', getSourceGroupChoices()),
				GetNumberField('Index', 'index', 1, 64, 1, 1),
			],
			callback: async (event) => {
				const sel = ActionUtil.getStringWithVariables(event, 'channel')
				const group = ActionUtil.getStringWithVariables(event, 'group')
				const index = ActionUtil.getNumberWithVariables(event, 'index')
				let cmd = ActionUtil.getMainInputConnectionGroupCommand(sel)
				await send(cmd, group)
				cmd = ActionUtil.getMainInputConnectionIndexCommand(sel)
				await send(cmd, index)
			},
		},
		[CommonActions.SetAltConnection]: {
			name: 'Set Channel/Aux Alt Connection',
			description: 'Set the index of the alt connection of a channel or aux',
			options: [
				GetDropdown('Channel', 'channel', [...state.namedChoices.channels, ...state.namedChoices.auxes]),
				GetDropdown('Group', 'group', getSourceGroupChoices()),
				GetNumberField('Index', 'index', 1, 64, 1, 1),
			],
			callback: async (event) => {
				const sel = ActionUtil.getStringWithVariables(event, 'channel')
				const group = ActionUtil.getStringWithVariables(event, 'group')
				const index = ActionUtil.getNumberWithVariables(event, 'index')
				let cmd = ActionUtil.getAltInputConnectionGroupCommand(sel)
				await send(cmd, group)
				cmd = ActionUtil.getAltInputConnectionIndexCommand(sel)
				await send(cmd, index)
			},
		},
		[CommonActions.SetAutoSourceSwitch]: {
			name: 'Set Channel/Aux Auto Source Switch',
			description: 'Enable or disable the global switching between main and alt inputs on a channel or aux',
			options: [
				GetDropdown('Channel', 'channel', [...state.namedChoices.channels, ...state.namedChoices.auxes]),
				GetDropdown('Auto Source Switch', 'auto_source', [
					getIdLabelPair('0', 'Individual'),
					getIdLabelPair('1', 'Global'),
					getIdLabelPair('-1', 'Toggle'),
				]),
			],
			callback: async (event) => {
				const sel = ActionUtil.getStringWithVariables(event, 'channel')
				const autoSource = ActionUtil.getNumberWithVariables(event, 'auto_source')
				const cmd = ActionUtil.getInputAutoSourceSwitchCommand(sel)
				await send(cmd, autoSource)
			},
		},
		[CommonActions.SetMainAlt]: {
			name: 'Set Channel/Aux Main/Alt',
			description: 'Set whether a channel or aux is using the main or alt input',
			options: [
				GetDropdown('Channel', 'channel', [...state.namedChoices.channels, ...state.namedChoices.auxes]),
				GetDropdown('Source', 'main_alt', [
					getIdLabelPair('0', 'Main'),
					getIdLabelPair('1', 'Alt'),
					getIdLabelPair('-1', 'Toggle'),
				]),
			],
			callback: async (event) => {
				const sel = ActionUtil.getStringWithVariables(event, 'channel')
				const mainAlt = ActionUtil.getNumberWithVariables(event, 'main_alt')
				const cmd = ActionUtil.getInputAltSourceCommand(sel)
				await send(cmd, mainAlt)
			},
		},
		[CommonActions.SetScribbleLight]: {
			name: 'Set Scribble Light',
			description: 'Set or toggle the scribble light state of a channel, aux, bus, dca, matrix, or main.',
			options: [
				GetDropdown('Selection', 'sel', [...allChannels, ...state.namedChoices.dcas]),
				GetOnOffToggleDropdown('led', 'Scribble Light', true),
			],
			callback: async (event) => {
				const sel = ActionUtil.getStringWithVariables(event, 'sel')
				const led = ActionUtil.getNumberWithVariables(event, 'led')
				const cmd = ActionUtil.getScribblelightCommand(sel, ActionUtil.getNodeNumberFromID(sel))
				await send(cmd, led)
			},
		},
		[CommonActions.SetScribbleLightColor]: {
			name: 'Set Scribble Light Color',
			description: 'Set the scribble light color of a channel, aux, bus, dca, matrix, or main.',
			options: [
				GetDropdown('Selection', 'sel', [...allChannels, ...state.namedChoices.dcas]),
				GetColorDropdown('color', 'Color'),
			],
			callback: async (event) => {
				const sel = ActionUtil.getStringWithVariables(event, 'sel')
				const cmd = ActionUtil.getColorCommand(sel, ActionUtil.getNodeNumberFromID(sel))
				await send(cmd, ActionUtil.getNumber(event, 'color'))
			},
		},
		[CommonActions.SetName]: {
			name: 'Set Name',
			description: 'Set the name of a channel, aux, bus, dca, matrix, main, or a mutegroup.',
			options: [
				GetDropdown('Selection', 'sel', [...allChannels, ...state.namedChoices.dcas, ...state.namedChoices.mutegroups]),
				getTextField('Name', 'name'),
			],
			callback: async (event) => {
				const name = ActionUtil.getStringWithVariables(event, 'name')
				const sel = ActionUtil.getStringWithVariables(event, 'sel')
				const cmd = ActionUtil.getNameCommand(sel, ActionUtil.getNodeNumberFromID(sel))
				await send(cmd, name)
			},
		},
		[CommonActions.SetIcon]: {
			name: 'Set Channel Icon',
			description: 'Set the icon displayed for a channel.',
			options: [
				GetDropdown('Selection', 'sel', [...allChannels, ...state.namedChoices.dcas]),
				GetDropdown('Icon', 'icon', getIconChoices()),
			],
			callback: async (event) => {
				const sel = ActionUtil.getStringWithVariables(event, 'sel')
				const icon = ActionUtil.getNumberWithVariables(event, 'icon')
				const cmd = ActionUtil.getIconCommand(sel, ActionUtil.getNodeNumberFromID(sel))
				await send(cmd, icon)
			},
		},
		////////////////////////////////////////////////////////////////
		// Gain
		////////////////////////////////////////////////////////////////
		[CommonActions.SetGain]: {
			name: 'Set Gain',
			description: 'Set the input gain of a channel or aux.',
			options: [
				GetDropdown('Channel', 'sel', [...state.namedChoices.channels, ...state.namedChoices.auxes]),
				GetNumberField('Gain (dB)', 'gain', -3.0, 45.5, 0.5, 0),
				...FadeDurationChoice(),
			],
			callback: async (event) => {
				const sel = ActionUtil.getStringWithVariables(event, 'sel')
				const gain = ActionUtil.getNumberWithVariables(event, 'gain')
				const cmd = ActionUtil.getGainCommand(sel, ActionUtil.getNodeNumberFromID(sel))
				ActionUtil.runTransition(cmd, 'gain', event, state, transitions, gain, false)
			},
			subscribe: (event) => {
				const sel = ActionUtil.getStringWithVariables(event, 'sel')
				const cmd = ActionUtil.getGainCommand(sel, ActionUtil.getNodeNumberFromID(sel))
				ensureLoaded(cmd)
			},
			optionsToMonitorForSubscribe: ['sel'],
			learn: async (event) => {
				const sel = ActionUtil.getStringWithVariables(event, 'sel')
				const cmd = ActionUtil.getGainCommand(sel, ActionUtil.getNodeNumberFromID(sel))
				return { gain: StateUtil.getNumberFromState(cmd, state) }
			},
		},
		[CommonActions.StoreGain]: {
			name: 'Store Gain',
			description: 'Store the gain of a channel or aux.',
			options: [GetDropdown('Selection', 'sel', allChannels)],
			callback: async (event) => {
				const sel = ActionUtil.getStringWithVariables(event, 'sel')
				const cmd = ActionUtil.getGainCommand(sel, ActionUtil.getNodeNumberFromID(sel))
				StateUtil.storeValueForCommand(cmd, state)
			},
			subscribe: (event) => {
				const sel = ActionUtil.getStringWithVariables(event, 'sel')
				const cmd = ActionUtil.getGainCommand(sel, ActionUtil.getNodeNumberFromID(sel))
				ensureLoaded(cmd)
			},
			optionsToMonitorForSubscribe: ['sel'],
		},
		[CommonActions.RestoreGain]: {
			name: 'Restore Gain',
			description: 'Restore the gain of a channel or aux.',
			options: [GetDropdown('Selection', 'sel', allChannels), ...FadeDurationChoice()],
			callback: async (event) => {
				const sel = ActionUtil.getStringWithVariables(event, 'sel')
				const cmd = ActionUtil.getGainCommand(sel, ActionUtil.getNodeNumberFromID(sel))
				const restoreVal = StateUtil.getValueFromKey(cmd, state)
				ActionUtil.runTransition(cmd, 'gain', event, state, transitions, restoreVal, false)
			},
		},
		[CommonActions.DeltaGain]: {
			name: 'Adjust Gain',
			description: 'Adjust the input gain of a channel or aux.',
			options: [
				GetDropdown('Selection', 'sel', allChannels),
				GetNumberField('Gain (dB)', 'gain', -48.5, 48.5, 0.5, 0),
				...FadeDurationChoice(),
			],
			callback: async (event) => {
				const sel = ActionUtil.getStringWithVariables(event, 'sel')
				const cmd = ActionUtil.getGainCommand(sel, ActionUtil.getNodeNumberFromID(sel))
				let targetValue = StateUtil.getNumberFromState(cmd, state)
				const delta = ActionUtil.getNumberWithVariables(event, 'gain')
				state.storeDelta(cmd, delta)
				if (targetValue != undefined) {
					targetValue += delta
					ActionUtil.runTransition(cmd, 'gain', event, state, transitions, targetValue, false)
				}
			},
			subscribe: (event) => {
				const sel = ActionUtil.getStringWithVariables(event, 'sel')
				const cmd = ActionUtil.getGainCommand(sel, ActionUtil.getNodeNumberFromID(sel))
				ensureLoaded(cmd)
			},
			optionsToMonitorForSubscribe: ['sel'],
		},
		[CommonActions.UndoDeltaGain]: {
			name: 'Undo Gain Adjust',
			description: 'Undo the previous input gain adjustment on a channel or aux.',
			options: [GetDropdown('Selection', 'sel', allChannels), ...FadeDurationChoice()],
			callback: async (event) => {
				const sel = ActionUtil.getStringWithVariables(event, 'sel')
				const cmd = ActionUtil.getGainCommand(sel, ActionUtil.getNodeNumberFromID(sel))
				let targetValue = StateUtil.getNumberFromState(cmd, state)
				const delta = state.restoreDelta(cmd)
				if (targetValue != undefined) {
					targetValue -= delta
					ActionUtil.runTransition(cmd, 'gain', event, state, transitions, targetValue, false)
				}
			},
			subscribe: (event) => {
				const sel = ActionUtil.getStringWithVariables(event, 'sel')
				const cmd = ActionUtil.getGainCommand(sel, ActionUtil.getNodeNumberFromID(sel))
				ensureLoaded(cmd)
			},
			optionsToMonitorForSubscribe: ['sel'],
		},
		////////////////////////////////////////////////////////////////
		// NORMAL
		////////////////////////////////////////////////////////////////
		[CommonActions.SetMute]: {
			name: 'Set Mute',
			description: 'Set or toggle the mute state of a channel, aux, bus, dca, matrix or main.',
			options: [
				GetDropdown('Selection', 'sel', [...allChannels, ...state.namedChoices.dcas, ...state.namedChoices.mutegroups]),
				GetMuteDropdown('mute', 'Mute', true),
			],
			callback: async (event) => {
				const sel = ActionUtil.getStringWithVariables(event, 'sel')
				const mute = ActionUtil.getNumberWithVariables(event, 'mute')
				const cmd = ActionUtil.getMuteCommand(sel, ActionUtil.getNodeNumberFromID(sel))
				await send(cmd, mute)
			},
		},
		////////////////////////////////////////////////////////////////
		// Fader
		////////////////////////////////////////////////////////////////
		[CommonActions.SetFader]: {
			name: 'Set Level',
			description: 'Set the fader level of a channel, aux, bus, dca, matrix or main to a value.',
			options: [
				GetDropdown('Selection', 'sel', [...allChannels, ...state.namedChoices.dcas]),
				...GetFaderInputField('level'),
			],
			callback: async (event) => {
				const sel = ActionUtil.getStringWithVariables(event, 'sel')
				const level = ActionUtil.getNumberWithVariables(event, 'level')
				const cmd = ActionUtil.getFaderCommand(sel, ActionUtil.getNodeNumberFromID(sel))
				runTransition(cmd, 'level', event, state, transitions, level)
			},
			subscribe: (event) => {
				const sel = ActionUtil.getStringWithVariables(event, 'sel')
				const cmd = ActionUtil.getFaderCommand(sel, ActionUtil.getNodeNumberFromID(sel))
				ensureLoaded(cmd)
			},
			optionsToMonitorForSubscribe: ['sel'],
			learn: async (event) => {
				const sel = ActionUtil.getStringWithVariables(event, 'sel')
				const cmd = ActionUtil.getFaderCommand(sel, ActionUtil.getNodeNumberFromID(sel))
				return { level: StateUtil.getNumberFromState(cmd, state) }
			},
		},
		[CommonActions.StoreFader]: {
			name: 'Store Level',
			description: 'Store the fader level of a channel, aux, bus, dca, matrix or main.',
			options: [GetDropdown('Selection', 'sel', [...allChannels, ...state.namedChoices.dcas])],
			callback: async (event) => {
				const sel = ActionUtil.getStringWithVariables(event, 'sel')
				const cmd = ActionUtil.getFaderCommand(sel, ActionUtil.getNodeNumberFromID(sel))
				StateUtil.storeValueForCommand(cmd, state)
			},
			subscribe: (event) => {
				const sel = ActionUtil.getStringWithVariables(event, 'sel')
				const cmd = ActionUtil.getFaderCommand(sel, ActionUtil.getNodeNumberFromID(sel))
				ensureLoaded(cmd)
			},
			optionsToMonitorForSubscribe: ['sel'],
		},
		[CommonActions.RestoreFader]: {
			name: 'Restore Level',
			description: 'Restore the fader level of a channel, aux, bus, dca, matrix or main.',
			options: [GetDropdown('Selection', 'sel', [...allChannels, ...state.namedChoices.dcas]), ...FadeDurationChoice()],
			callback: async (event) => {
				const sel = ActionUtil.getStringWithVariables(event, 'sel')
				const cmd = ActionUtil.getFaderCommand(sel, ActionUtil.getNodeNumberFromID(sel))
				const restoreVal = StateUtil.getValueFromKey(cmd, state)
				ActionUtil.runTransition(cmd, 'level', event, state, transitions, restoreVal)
			},
		},
		[CommonActions.DeltaFader]: {
			name: 'Adjust Fader Level',
			description: 'Adjust the level of a channel, aux, bus, dca, matrix or main.',
			options: [
				GetDropdown('Selection', 'sel', [...allChannels, ...state.namedChoices.dcas]),
				...GetFaderDeltaInputField('delta', 'Adjust'),
			],
			callback: async (event) => {
				const sel = ActionUtil.getStringWithVariables(event, 'sel')
				const cmd = ActionUtil.getFaderCommand(sel, ActionUtil.getNodeNumberFromID(sel))
				let targetValue = StateUtil.getNumberFromState(cmd, state)
				const delta = ActionUtil.getNumberWithVariables(event, 'delta')
				state.storeDelta(cmd, delta)
				if (targetValue != undefined) {
					if (targetValue < -90) {
						targetValue = -90
					}
					targetValue += delta
					ActionUtil.runTransition(cmd, 'level', event, state, transitions, targetValue, true)
				}
			},
			subscribe: (event) => {
				const sel = ActionUtil.getStringWithVariables(event, 'sel')
				const cmd = ActionUtil.getFaderCommand(sel, ActionUtil.getNodeNumberFromID(sel))
				ensureLoaded(cmd)
			},
			optionsToMonitorForSubscribe: ['sel'],
		},
		[CommonActions.UndoDeltaFader]: {
			name: 'Undo Level Adjust',
			description: 'Undo the previous level adjustment on a channel, aux, bus, dca, matrix or main.',
			options: [GetDropdown('Selection', 'sel', [...allChannels, ...state.namedChoices.dcas]), ...FadeDurationChoice()],
			callback: async (event) => {
				const sel = ActionUtil.getStringWithVariables(event, 'sel')
				const cmd = ActionUtil.getFaderCommand(sel, ActionUtil.getNodeNumberFromID(sel))
				let targetValue = StateUtil.getNumberFromState(cmd, state)
				const delta = state.restoreDelta(cmd)
				if (targetValue != undefined) {
					targetValue -= delta
					ActionUtil.runTransition(cmd, 'level', event, state, transitions, targetValue)
				}
			},
			subscribe: (event) => {
				const sel = ActionUtil.getStringWithVariables(event, 'sel')
				const cmd = ActionUtil.getFaderCommand(sel, ActionUtil.getNodeNumberFromID(sel))
				ensureLoaded(cmd)
			},
			optionsToMonitorForSubscribe: ['sel'],
		},

		////////////////////////////////////////////////////////////////
		// Panorama
		////////////////////////////////////////////////////////////////
		[CommonActions.SetPanorama]: {
			name: 'Set Panorama',
			description: 'Set the panorama of a channel, aux, bus, matrix or main.',
			options: [GetDropdown('Selection', 'sel', allChannels), ...GetPanoramaSlider('pan')],
			callback: async (event) => {
				const sel = ActionUtil.getStringWithVariables(event, 'sel')
				const pan = ActionUtil.getNumberWithVariables(event, 'pan')
				const cmd = ActionUtil.getPanoramaCommand(sel, ActionUtil.getNodeNumberFromID(sel))
				runTransition(cmd, 'pan', event, state, transitions, pan, false)
			},
			subscribe: (event) => {
				const sel = ActionUtil.getStringWithVariables(event, 'sel')
				const cmd = ActionUtil.getPanoramaCommand(sel, ActionUtil.getNodeNumberFromID(sel))
				ensureLoaded(cmd)
			},
			optionsToMonitorForSubscribe: ['sel'],
			learn: async (event) => {
				const sel = ActionUtil.getStringWithVariables(event, 'sel')
				const cmd = ActionUtil.getPanoramaCommand(sel, ActionUtil.getNodeNumberFromID(sel))
				return { pan: StateUtil.getNumberFromState(cmd, state) }
			},
		},
		[CommonActions.StorePanorama]: {
			name: 'Store Panorama',
			description: 'Store the panorama of a channel, aux, bus, matrix or main.',
			options: [GetDropdown('Selection', 'sel', allChannels)],
			callback: async (event) => {
				const sel = ActionUtil.getStringWithVariables(event, 'sel')
				const cmd = ActionUtil.getPanoramaCommand(sel, ActionUtil.getNodeNumberFromID(sel))
				StateUtil.storeValueForCommand(cmd, state)
			},
			subscribe: (event) => {
				const sel = ActionUtil.getStringWithVariables(event, 'sel')
				const cmd = ActionUtil.getPanoramaCommand(sel, ActionUtil.getNodeNumberFromID(sel))
				ensureLoaded(cmd)
			},
			optionsToMonitorForSubscribe: ['sel'],
		},
		[CommonActions.RestorePanorama]: {
			name: 'Restore Panorama',
			description: 'Restore the panorama of a channel, aux, bus, matrix or main.',
			options: [GetDropdown('Selection', 'sel', allChannels), ...FadeDurationChoice()],
			callback: async (event) => {
				const sel = ActionUtil.getStringWithVariables(event, 'sel')
				const cmd = ActionUtil.getPanoramaCommand(sel, ActionUtil.getNodeNumberFromID(sel))
				const restoreVal = StateUtil.getValueFromKey(cmd, state)
				ActionUtil.runTransition(cmd, 'pan', event, state, transitions, restoreVal, false)
			},
		},
		[CommonActions.DeltaPanorama]: {
			name: 'Adjust Panorama',
			description: 'Adjust the panorama of a channel, aux, bus, matrix or main.',
			options: [GetDropdown('Selection', 'sel', allChannels), ...GetPanoramaDeltaSlider('pan', 'Panorama')],
			callback: async (event) => {
				const sel = ActionUtil.getStringWithVariables(event, 'sel')
				const cmd = ActionUtil.getPanoramaCommand(sel, ActionUtil.getNodeNumberFromID(sel))
				let targetValue = StateUtil.getNumberFromState(cmd, state)
				const delta = ActionUtil.getNumberWithVariables(event, 'pan')
				state.storeDelta(cmd, delta)
				if (targetValue != undefined) {
					targetValue += delta
					ActionUtil.runTransition(cmd, 'pan', event, state, transitions, targetValue, false)
				}
			},
			subscribe: (event) => {
				const sel = ActionUtil.getStringWithVariables(event, 'sel')
				const cmd = ActionUtil.getPanoramaCommand(sel, ActionUtil.getNodeNumberFromID(sel))
				ensureLoaded(cmd)
			},
			optionsToMonitorForSubscribe: ['sel'],
		},
		[CommonActions.UndoDeltaPanorama]: {
			name: 'Undo Panorama Adjust',
			description: 'Undo the previous adjustment on the panorama of a channel, aux, bus, matrix or main.',
			options: [GetDropdown('Selection', 'sel', allChannels), ...FadeDurationChoice()],
			callback: async (event) => {
				const sel = ActionUtil.getStringWithVariables(event, 'sel')
				const cmd = ActionUtil.getPanoramaCommand(sel, ActionUtil.getNodeNumberFromID(sel))
				let targetValue = StateUtil.getNumberFromState(cmd, state)
				const delta = state.restoreDelta(cmd)
				if (targetValue != undefined) {
					targetValue -= delta
					ActionUtil.runTransition(cmd, 'pan', event, state, transitions, targetValue, false)
				}
			},
			subscribe: (event) => {
				const sel = ActionUtil.getStringWithVariables(event, 'sel')
				const cmd = ActionUtil.getPanoramaCommand(sel, ActionUtil.getNodeNumberFromID(sel))
				ensureLoaded(cmd)
			},
			optionsToMonitorForSubscribe: ['sel'],
		},
		////////////////////////////////////////////////////////////////
		// Solo
		////////////////////////////////////////////////////////////////
		[CommonActions.SetSolo]: {
			name: 'Set Solo',
			description: 'Set the solo state for a channel, aux, bux, matrix or main',
			options: [
				GetDropdown('Selection', 'sel', [...allChannels, ...state.namedChoices.dcas]),
				GetOnOffToggleDropdown('solo', 'Solo', true),
			],
			callback: async (event) => {
				const sel = ActionUtil.getStringWithVariables(event, 'sel')
				const solo = ActionUtil.getNumberWithVariables(event, 'solo')
				const cmd = ActionUtil.getSoloCommand(sel, ActionUtil.getNodeNumberFromID(sel))
				await send(cmd, solo)
			},
		},
		[CommonActions.ClearSolo]: {
			name: 'Clear Solo',
			description: 'Clear the Solo from all channels, auxes, busses, matrices and mains.',
			options: [],
			callback: async (_) => {
				const extractNumber = (id: string): number | null => {
					const match = id.match(/\/(\d+)$/)
					return match ? parseInt(match[1], 10) : null
				}

				for (const channel of allChannels) {
					const id = channel.id as string
					const number = extractNumber(id)
					if (number !== null) {
						const cmd = ActionUtil.getSoloCommand(id, number)
						await send(cmd, 0)
					}
				}
			},
		},
		////////////////////////////////////////////////////////////////
		// Delay
		////////////////////////////////////////////////////////////////
		[CommonActions.SetDelay]: {
			name: 'Set Delay',
			description: 'Enable or disable the delay of a channel, bus, matrix or main.',
			options: [
				GetDropdown('Selection', 'sel', [
					...state.namedChoices.channels,
					...state.namedChoices.matrices,
					...state.namedChoices.busses,
					...state.namedChoices.mains,
				]),
				GetOnOffToggleDropdown('delay', 'Delay', true),
			],
			callback: async (event) => {
				const sel = ActionUtil.getStringWithVariables(event, 'sel')
				const cmd = ActionUtil.getDelayOnCommand(sel, ActionUtil.getNodeNumberFromID(sel))
				const delay = ActionUtil.getNumberWithVariables(event, 'delay')
				await send(cmd, delay)
			},
		},

		[CommonActions.SetDelayAmount]: {
			name: 'Set Delay Mode',
			description: 'Set the delay mode of a channel, bus, matrix or main.',
			options: [
				GetDropdown('Selection', 'sel', [
					...state.namedChoices.channels,
					...state.namedChoices.matrices,
					...state.namedChoices.busses,
					...state.namedChoices.mains,
				]),
				{ ...GetDropdown('Delay Mode', 'mode', getDelayModes()), disableAutoExpression: true },
				{
					...GetNumberField('Amount (meters)', 'amount_m', 0, 150, 0.1, 0),
					isVisibleExpression: `$(options:mode) == 'M'`,
				},
				{
					...GetNumberField('Amount (ft)', 'amount_ft', 0.5, 500, 0.5, 0.5),
					isVisibleExpression: `$(options:mode) == 'FT'`,
				},
				{
					...GetNumberField('Amount (ms)', 'amount_ms', 0.5, 500, 0.1, 0.5),
					isVisibleExpression: `$(options:mode) == 'MS'`,
				},
				{
					...GetNumberField('Amount (samples)', 'amount_samples', 16, 500, 1, 16),
					isVisibleExpression: `$(options:mode) == 'SMP'`,
				},
			],
			callback: async (event) => {
				const sel = ActionUtil.getStringWithVariables(event, 'sel')
				const mode = ActionUtil.getStringWithVariables(event, 'mode')
				await send(ActionUtil.getDelayModeCommand(sel, ActionUtil.getNodeNumberFromID(sel)), mode)
				switch (mode) {
					case 'M':
						await send(
							ActionUtil.getDelayAmountCommand(sel, ActionUtil.getNodeNumberFromID(sel)),
							ActionUtil.getNumber(event, 'amount_m'),
							true,
						)
						break
					case 'FT':
						await send(
							ActionUtil.getDelayAmountCommand(sel, ActionUtil.getNodeNumberFromID(sel)),
							ActionUtil.getNumber(event, 'amount_ft'),
							true,
						)
						break
					case 'MS':
						await send(
							ActionUtil.getDelayAmountCommand(sel, ActionUtil.getNodeNumberFromID(sel)),
							ActionUtil.getNumber(event, 'amount_ms'),
							true,
						)
						break
					case 'SMP':
						await send(
							ActionUtil.getDelayAmountCommand(sel, ActionUtil.getNodeNumberFromID(sel)),
							ActionUtil.getNumber(event, 'amount_samples'),
							true,
						)
						break
				}
			},
		},
		////////////////////////////////////////////////////////////////
		// Gate
		////////////////////////////////////////////////////////////////
		[CommonActions.SetGateOn]: {
			name: 'Set Gate On',
			description: 'Enable, disable or toggle the on-state of a gate on a channel',
			options: [
				GetDropdown('Selection', 'sel', state.namedChoices.channels),
				GetOnOffToggleDropdown('enable', 'Enable', true),
			],
			callback: async (event) => {
				const sel = ActionUtil.getStringWithVariables(event, 'sel')
				const enable = ActionUtil.getNumberWithVariables(event, 'enable')
				const cmd = ActionUtil.getGateEnableCommand(sel, ActionUtil.getNodeNumberFromID(sel))
				await send(cmd, enable)
			},
		},
		////////////////////////////////////////////////////////////////
		// EQ
		////////////////////////////////////////////////////////////////
		[CommonActions.SetEqOn]: {
			name: 'Set EQ On',
			description: 'Enable, disable or toggle the on-state of an EQ on a channel, bus, aux, matrix or main.',
			options: [GetDropdown('Selection', 'sel', allChannels), GetOnOffToggleDropdown('enable', 'Enable', true)],
			callback: async (event) => {
				const sel = ActionUtil.getStringWithVariables(event, 'sel')
				const cmd = ActionUtil.getEqEnableCommand(sel, ActionUtil.getNodeNumberFromID(sel))
				const enable = ActionUtil.getNumberWithVariables(event, 'enable')
				await send(cmd, enable)
			},
		},
		[CommonActions.SetEqBand]: {
			name: 'Set EQ Band',
			description: 'Set the gain, frequency or Q of a WING EQ band on a channel, aux, bus, matrix or main.',
			options: [
				GetDropdown('Selection', 'sel', allChannels),
				GetDropdown('Band', 'band', EqBandChoices),
				GetDropdown('Parameter', 'parameter', EqBandParameterChoices),
				...EqBandValueFields('parameter'),
			],
			callback: async (event) => {
				const target = eqBandTarget(event)
				if (!target) return
				const value = ActionUtil.getNumberWithVariables(event, target.parameter)
				await sendEqBand(target, value)
			},
			subscribe: (event) => {
				const target = eqBandTarget(event)
				if (target) ensureLoaded(target.cmd)
			},
			optionsToMonitorForSubscribe: ['sel', 'band', 'parameter'],
			learn: async (event) => {
				const target = eqBandTarget(event)
				if (!target) return undefined
				return { [target.parameter]: StateUtil.getNumberFromState(target.cmd, state) }
			},
		},
		[CommonActions.DeltaEqBand]: {
			name: 'Adjust EQ Band',
			description: 'Adjust gain, frequency (octaves) or Q of a WING EQ band of a channel, aux, bus, matrix or main.',
			options: [
				GetDropdown('Selection', 'sel', allChannels),
				GetDropdown('Band', 'band', EqBandChoices),
				GetDropdown('Parameter', 'parameter', EqBandParameterChoices),
				...EqBandDeltaFields('parameter'),
			],
			callback: async (event) => {
				const target = eqBandTarget(event)
				if (!target) return
				const current = StateUtil.getNumberFromState(target.cmd, state)
				if (current === undefined) return
				const delta = ActionUtil.getNumberWithVariables(event, target.parameter)
				const value = target.parameter === 'frequency' ? current * 2 ** delta : current + delta
				await sendEqBand(target, value)
			},
			subscribe: (event) => {
				const target = eqBandTarget(event)
				if (target) ensureLoaded(target.cmd)
			},
			optionsToMonitorForSubscribe: ['sel', 'band', 'parameter'],
		},
		////////////////////////////////////////////////////////////////
		// Dynamics
		////////////////////////////////////////////////////////////////
		[CommonActions.SetDynamicsOn]: {
			name: 'Set Dynamics On',
			description: 'Enable, disable or toggle the on-state of dynamics on a channel, bus, aux, matrix or main.',
			options: [GetDropdown('Selection', 'sel', allChannels), GetOnOffToggleDropdown('enable', 'Enable', true)],
			callback: async (event) => {
				const sel = ActionUtil.getStringWithVariables(event, 'sel')
				const cmd = ActionUtil.getDynamicsEnableCommand(sel, ActionUtil.getNodeNumberFromID(sel))
				const enable = ActionUtil.getNumberWithVariables(event, 'enable')
				await send(cmd, enable)
			},
		},
		////////////////////////////////////////////////////////////////
		// Send Fader
		////////////////////////////////////////////////////////////////
		[CommonActions.SetSendFader]: {
			name: 'Set Send Level',
			description: 'Set the send level from a destination channel strip to a source',
			options: [...GetSendSourceDestinationFields(allSendSources, sendDestinations), ...GetFaderInputField('level')],
			callback: async (event) => {
				const { src, dest } = ActionUtil.GetSendSourceDestinationFieldsWithVariables(event)
				if (skipInvalidSend(src, dest)) return
				const level = ActionUtil.getNumberWithVariables(event, 'level')
				const cmd = ActionUtil.getSendLevelCommand(src, dest)
				runTransition(cmd, 'level', event, state, transitions, level)
			},
			subscribe: (event) => {
				const { src, dest } = ActionUtil.GetSendSourceDestinationFieldsWithVariables(event)
				if (ActionUtil.getInvalidSendWarning(src, dest)) return
				const cmd = ActionUtil.getSendLevelCommand(src, dest)
				ensureLoaded(cmd)
			},
			optionsToMonitorForSubscribe: ['src', 'dest'],
		},
		[CommonActions.StoreSendFader]: {
			name: 'Store Send Level',
			description: 'Store the send level from a destination channel strip to a source',
			options: [...GetSendSourceDestinationFields(allSendSources, sendDestinations)],
			callback: async (event) => {
				const { src, dest } = ActionUtil.GetSendSourceDestinationFieldsWithVariables(event)
				if (skipInvalidSend(src, dest)) return
				const cmd = ActionUtil.getSendLevelCommand(src, dest)
				StateUtil.storeValueForCommand(cmd, state)
			},
			subscribe: (event) => {
				const { src, dest } = ActionUtil.GetSendSourceDestinationFieldsWithVariables(event)
				if (ActionUtil.getInvalidSendWarning(src, dest)) return
				const cmd = ActionUtil.getSendLevelCommand(src, dest)
				ensureLoaded(cmd)
			},
			optionsToMonitorForSubscribe: ['src', 'dest'],
		},
		[CommonActions.RestoreSendFader]: {
			name: 'Restore Send Level',
			description: 'Restore the send level from a destination channel strip to a source',
			options: [...GetSendSourceDestinationFields(allSendSources, sendDestinations), ...FadeDurationChoice()],
			callback: async (event) => {
				const { src, dest } = ActionUtil.GetSendSourceDestinationFieldsWithVariables(event)
				if (skipInvalidSend(src, dest)) return
				const cmd = ActionUtil.getSendLevelCommand(src, dest)
				const restoreVal = StateUtil.getValueFromKey(cmd, state)
				ActionUtil.runTransition(cmd, 'level', event, state, transitions, restoreVal)
			},
		},
		[CommonActions.DeltaSendFader]: {
			name: 'Adjust Send Level',
			description: 'Adjust the send level from a destination channel strip to a source',
			options: [
				...GetSendSourceDestinationFields(allSendSources, sendDestinations),
				...GetFaderDeltaInputField('delta', 'Adjust'),
			],
			callback: async (event) => {
				const { src, dest } = ActionUtil.GetSendSourceDestinationFieldsWithVariables(event)
				if (skipInvalidSend(src, dest)) return
				const cmd = ActionUtil.getSendLevelCommand(src, dest)
				let targetValue = StateUtil.getNumberFromState(cmd, state)
				const delta = ActionUtil.getNumberWithVariables(event, 'delta')
				state.storeDelta(cmd, delta)
				if (targetValue != undefined) {
					if (targetValue < -90) {
						targetValue = -90
					}
					targetValue += delta
					ActionUtil.runTransition(cmd, 'level', event, state, transitions, targetValue, true)
				}
			},
			subscribe: (event) => {
				const { src, dest } = ActionUtil.GetSendSourceDestinationFieldsWithVariables(event)
				if (ActionUtil.getInvalidSendWarning(src, dest)) return
				const cmd = ActionUtil.getSendLevelCommand(src, dest)
				ensureLoaded(cmd)
			},
			optionsToMonitorForSubscribe: ['src', 'dest'],
		},
		[CommonActions.UndoDeltaSendFader]: {
			name: 'Undo Send Level Adjust',
			description: 'Undo the previous send level adjustment from a destination channel strip to a source',
			options: [...GetSendSourceDestinationFields(allSendSources, sendDestinations), ...FadeDurationChoice()],
			callback: async (event) => {
				const { src, dest } = ActionUtil.GetSendSourceDestinationFieldsWithVariables(event)
				if (skipInvalidSend(src, dest)) return
				const cmd = ActionUtil.getSendLevelCommand(src, dest)
				let targetValue = StateUtil.getNumberFromState(cmd, state)
				const delta = state.restoreDelta(cmd)
				if (targetValue != undefined) {
					targetValue -= delta
					ActionUtil.runTransition(cmd, 'level', event, state, transitions, targetValue)
				}
			},
			subscribe: (event) => {
				const { src, dest } = ActionUtil.GetSendSourceDestinationFieldsWithVariables(event)
				if (ActionUtil.getInvalidSendWarning(src, dest)) return
				const cmd = ActionUtil.getSendLevelCommand(src, dest)
				ensureLoaded(cmd)
			},
			optionsToMonitorForSubscribe: ['src', 'dest'],
		},
		[CommonActions.SetSendMute]: {
			name: 'Set Send Mute',
			description: 'Set or toggle the mute state of a send from a destination channel strip to a source',
			options: [
				...GetSendSourceDestinationFields(allSendSources, sendDestinations),
				GetMuteDropdown('mute', 'Mute', true),
			],
			callback: async (event) => {
				const { src, dest } = ActionUtil.GetSendSourceDestinationFieldsWithVariables(event)
				if (skipInvalidSend(src, dest)) return
				const cmd = ActionUtil.getSendMuteCommand(src, dest)
				let val = ActionUtil.getNumberWithVariables(event, 'mute')
				// Mute states are inverted for sends
				if (val != -1) {
					val = val == 0 ? 1 : 0
				}
				await send(cmd, val)
			},
		},
		////////////////////////////////////////////////////////////////
		// Send Panorama
		////////////////////////////////////////////////////////////////
		[CommonActions.SetSendPanorama]: {
			name: 'Set Send Panorama',
			description: 'Set the panorama of a send from a channel or aux to a bus or matrix.',
			options: [
				GetDropdown('From', 'src', [...state.namedChoices.channels, ...state.namedChoices.auxes]),
				GetDropdown('To', 'dest', [...state.namedChoices.busses, ...state.namedChoices.matrices]),
				...GetPanoramaSlider('pan'),
			],
			callback: async (event) => {
				const src = ActionUtil.getStringWithVariables(event, 'src')
				const dest = ActionUtil.getStringWithVariables(event, 'dest')
				const pan = ActionUtil.getNumberWithVariables(event, 'pan')
				const cmd = ActionUtil.getSendPanoramaCommand(src, dest)
				runTransition(cmd, 'pan', event, state, transitions, pan, false)
			},
			subscribe: (event) => {
				const src = ActionUtil.getStringWithVariables(event, 'src')
				const dest = ActionUtil.getStringWithVariables(event, 'dest')
				const cmd = ActionUtil.getSendPanoramaCommand(src, dest)
				ensureLoaded(cmd)
			},
			optionsToMonitorForSubscribe: ['src', 'dest'],
			learn: async (event) => {
				const src = ActionUtil.getStringWithVariables(event, 'src')
				const dest = ActionUtil.getStringWithVariables(event, 'dest')
				const cmd = ActionUtil.getSendPanoramaCommand(src, dest)
				return { pan: StateUtil.getNumberFromState(cmd, state) }
			},
		},
		[CommonActions.StoreSendPanorama]: {
			name: 'Store Send Panorama',
			description: 'Store the panorama of a send from a channel or aux to a bus or matrix.',
			options: [
				GetDropdown('From', 'src', [...state.namedChoices.channels, ...state.namedChoices.auxes]),
				GetDropdown('To', 'dest', [...state.namedChoices.busses, ...state.namedChoices.matrices]),
			],
			callback: async (event) => {
				const src = ActionUtil.getStringWithVariables(event, 'src')
				const dest = ActionUtil.getStringWithVariables(event, 'dest')
				const cmd = ActionUtil.getSendPanoramaCommand(src, dest)
				StateUtil.storeValueForCommand(cmd, state)
			},
			subscribe: (event) => {
				const src = ActionUtil.getStringWithVariables(event, 'src')
				const dest = ActionUtil.getStringWithVariables(event, 'dest')
				const cmd = ActionUtil.getSendPanoramaCommand(src, dest)
				ensureLoaded(cmd)
			},
			optionsToMonitorForSubscribe: ['src', 'dest'],
		},
		[CommonActions.RestoreSendPanorama]: {
			name: 'Restore Send Panorama',
			description: 'Restore the panorama of a send from a channel or aux to a bus or matrix.',
			options: [
				GetDropdown('From', 'src', [...state.namedChoices.channels, ...state.namedChoices.auxes]),
				GetDropdown('To', 'dest', [...state.namedChoices.busses, ...state.namedChoices.matrices]),
				...FadeDurationChoice(),
			],
			callback: async (event) => {
				const src = ActionUtil.getStringWithVariables(event, 'src')
				const dest = ActionUtil.getStringWithVariables(event, 'dest')
				const cmd = ActionUtil.getSendPanoramaCommand(src, dest)
				const restoreVal = StateUtil.getValueFromKey(cmd, state)
				ActionUtil.runTransition(cmd, 'pan', event, state, transitions, restoreVal, false)
			},
		},
		[CommonActions.DeltaSendPanorama]: {
			name: 'Adjust Send Panorama',
			description: 'Adjust the panorama of a send from a channel or aux to a bus or matrix.',
			options: [
				GetDropdown('From', 'src', [...state.namedChoices.channels, ...state.namedChoices.auxes]),
				GetDropdown('To', 'dest', [...state.namedChoices.busses, ...state.namedChoices.matrices]),
				...GetPanoramaDeltaSlider('delta', 'Panorama'),
			],
			callback: async (event) => {
				const src = ActionUtil.getStringWithVariables(event, 'src')
				const dest = ActionUtil.getStringWithVariables(event, 'dest')
				const cmd = ActionUtil.getSendPanoramaCommand(src, dest)
				let targetValue = StateUtil.getNumberFromState(cmd, state)
				const delta = ActionUtil.getNumberWithVariables(event, 'delta')
				state.storeDelta(cmd, delta)
				if (targetValue != undefined) {
					targetValue += delta
					ActionUtil.runTransition(cmd, 'pan', event, state, transitions, targetValue, false)
				}
			},
			subscribe: (event) => {
				const src = ActionUtil.getStringWithVariables(event, 'src')
				const dest = ActionUtil.getStringWithVariables(event, 'dest')
				const cmd = ActionUtil.getSendPanoramaCommand(src, dest)
				ensureLoaded(cmd)
			},
			optionsToMonitorForSubscribe: ['src', 'dest'],
		},
		[CommonActions.UndoDeltaSendPanorama]: {
			name: 'Undo Send Panorama Adjust',
			description: 'Undo the panorama adjustment of a send from a channel or aux to a bus or matrix.',
			options: [
				GetDropdown('From', 'src', [...state.namedChoices.channels, ...state.namedChoices.auxes]),
				GetDropdown('To', 'dest', [...state.namedChoices.busses, ...state.namedChoices.matrices]),
				...FadeDurationChoice(),
			],
			callback: async (event) => {
				const src = ActionUtil.getStringWithVariables(event, 'src')
				const dest = ActionUtil.getStringWithVariables(event, 'dest')
				const cmd = ActionUtil.getSendPanoramaCommand(src, dest)
				let targetValue = StateUtil.getNumberFromState(cmd, state)
				const delta = state.restoreDelta(cmd)
				if (targetValue != undefined) {
					targetValue -= delta
					ActionUtil.runTransition(cmd, 'pan', event, state, transitions, targetValue, false)
				}
			},
			subscribe: (event) => {
				const src = ActionUtil.getStringWithVariables(event, 'src')
				const dest = ActionUtil.getStringWithVariables(event, 'dest')
				const cmd = ActionUtil.getSendPanoramaCommand(src, dest)
				ensureLoaded(cmd)
			},
			optionsToMonitorForSubscribe: ['src', 'dest'],
		},
		[CommonActions.SetInsertOn]: {
			name: 'Set Insert On',
			description: 'Enable or disable an insert for a channel, aux, bus, matrix or main.',
			options: [
				GetDropdown('Insert', 'insert', [
					getIdLabelPair('pre', 'Pre-Insert'),
					getIdLabelPair('post', 'Post-Insert'),
					getIdLabelPair('pre-post', 'Both'),
				]),
				GetDropdown('Selection', 'sel', [...allChannels]),
				GetOnOffToggleDropdown('enable', 'Enable', true),
			],
			callback: async (event) => {
				const insert = ActionUtil.getStringWithVariables(event, 'insert')
				const sel = ActionUtil.getStringWithVariables(event, 'sel')
				const val = ActionUtil.getNumberWithVariables(event, 'enable')
				const nodeNum = ActionUtil.getNodeNumberFromID(sel)
				if (insert.includes('pre')) {
					const cmd = ActionUtil.getPreInsertOnCommand(sel, nodeNum)
					const currentVal = StateUtil.getBooleanFromState(cmd, state)
					if (val < 2) {
						await send(cmd, val)
					} else {
						await send(cmd, Number(!currentVal))
					}
				}
				if (insert.includes('post')) {
					const cmd = ActionUtil.getPostInsertCommand(sel, nodeNum)
					if (cmd == '') return // if an aux is requested
					const currentVal = StateUtil.getBooleanFromState(cmd, state)
					if (val < 2) {
						await send(cmd, val)
					} else {
						await send(cmd, Number(!currentVal))
					}
				}
			},
			subscribe: (event) => {
				const insert = ActionUtil.getStringWithVariables(event, 'insert')
				const sel = ActionUtil.getStringWithVariables(event, 'sel')
				const nodeNum = ActionUtil.getNodeNumberFromID(sel)
				if (insert.includes('pre')) {
					const cmd = ActionUtil.getPreInsertOnCommand(sel, nodeNum)
					ensureLoaded(cmd)
				}
				if (insert.includes('post')) {
					const cmd = ActionUtil.getPreInsertOnCommand(sel, nodeNum)
					ensureLoaded(cmd)
				}
			},
			optionsToMonitorForSubscribe: ['insert', 'sel'],
		},
	}

	return actions
}
