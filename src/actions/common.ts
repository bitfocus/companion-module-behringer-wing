import type { CompanionActionDefinitions, CompanionOptionValues, StringKeys } from '@companion-module/base'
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
	GetSendSourcesDestinationFields,
	GetSendSourcesDropdown,
	GetSendTapDropdown,
	GetSendPanLinkDropdown,
} from '../choices/common.js'
import { faderLevel, num, numericFamily, setter, str, stripParam, withinRange } from './factories.js'
import { eqBandPath, parseStrip, resolveSel, sendSelPath, type SendLeaf, type StripParam } from '../paths/index.js'
import { sendTapCommand } from './send-tap.js'
import { eachPickedSend, sendLeafTarget } from './send-sources.js'
import type { ActionSchema, InstanceBaseExt } from '../types.js'
import type { WingConfig } from '../config.js'
import * as ActionUtil from './utils.js'
import type { SendOptions, SendSourcesOptions, WithOptions } from './utils.js'
import { StateUtil } from '../state/index.js'
import { FeedbackId } from '../feedbacks/utils.js'
import { FadeDurationChoice, type FadeOptions } from '../choices/fades.js'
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
	SetSendTap = 'set-send-tap',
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
	SetSendPanLink = 'set-send-pan-link',
	SetSendPreAlwaysOn = 'set-send-pre-always-on',

	// Inserts
	SetInsertOn = 'set-insert-on',
}

type Sel = { sel: string }
type Channel = { channel: string }
type Faded<O> = O & FadeOptions
type Connection = Channel & { group: string; index: number }
type EqBand = Sel & { band: string; parameter: EqBandParameter; gain: number; frequency: number; q: number }

export type CommonActionSchemas = {
	[CommonActions.SetMainConnection]: ActionSchema<Connection>
	[CommonActions.SetAltConnection]: ActionSchema<Connection>
	[CommonActions.SetAutoSourceSwitch]: ActionSchema<Channel & { auto_source: string }>
	[CommonActions.SetMainAlt]: ActionSchema<Channel & { main_alt: string }>
	[CommonActions.SetScribbleLight]: ActionSchema<Sel & { led: string }>
	[CommonActions.SetScribbleLightColor]: ActionSchema<Sel & { color: string }>
	[CommonActions.SetName]: ActionSchema<Sel & { name: string }>
	[CommonActions.SetIcon]: ActionSchema<Sel & { icon: string }>
	[CommonActions.SetSolo]: ActionSchema<Sel & { solo: string }>
	[CommonActions.ClearSolo]: ActionSchema<Record<never, never>>
	[CommonActions.SetGain]: ActionSchema<Faded<Sel & { gain: number }>>
	[CommonActions.StoreGain]: ActionSchema<Sel>
	[CommonActions.RestoreGain]: ActionSchema<Faded<Sel>>
	[CommonActions.DeltaGain]: ActionSchema<Faded<Sel & { gain: number }>>
	[CommonActions.UndoDeltaGain]: ActionSchema<Faded<Sel>>
	[CommonActions.SetMute]: ActionSchema<Sel & { mute: string }>
	[CommonActions.SetFader]: ActionSchema<Faded<Sel & { level: number | string }>>
	[CommonActions.StoreFader]: ActionSchema<Sel>
	[CommonActions.RestoreFader]: ActionSchema<Faded<Sel>>
	[CommonActions.DeltaFader]: ActionSchema<Faded<Sel & { delta: number }>>
	[CommonActions.UndoDeltaFader]: ActionSchema<Faded<Sel>>
	[CommonActions.SetPanorama]: ActionSchema<Faded<Sel & { pan: number }>>
	[CommonActions.StorePanorama]: ActionSchema<Sel>
	[CommonActions.RestorePanorama]: ActionSchema<Faded<Sel>>
	[CommonActions.DeltaPanorama]: ActionSchema<Faded<Sel & { pan: number }>>
	[CommonActions.UndoDeltaPanorama]: ActionSchema<Faded<Sel>>
	[CommonActions.SetDelay]: ActionSchema<Sel & { delay: string }>
	[CommonActions.SetDelayAmount]: ActionSchema<
		Sel & { mode: string; amount_m: number; amount_ft: number; amount_ms: number; amount_samples: number }
	>
	[CommonActions.SetGateOn]: ActionSchema<Sel & { enable: string }>
	[CommonActions.SetEqOn]: ActionSchema<Sel & { enable: string }>
	[CommonActions.SetEqBand]: ActionSchema<EqBand>
	[CommonActions.DeltaEqBand]: ActionSchema<EqBand>
	[CommonActions.SetDynamicsOn]: ActionSchema<Sel & { enable: string }>
	[CommonActions.SetSendMute]: ActionSchema<SendSourcesOptions & { mute: string }>
	[CommonActions.SetSendTap]: ActionSchema<SendSourcesOptions & { tap: string }>
	[CommonActions.SetSendFader]: ActionSchema<Faded<SendSourcesOptions & { level: number | string }>>
	[CommonActions.StoreSendFader]: ActionSchema<SendOptions>
	[CommonActions.RestoreSendFader]: ActionSchema<Faded<SendOptions>>
	[CommonActions.DeltaSendFader]: ActionSchema<Faded<SendOptions & { delta: number }>>
	[CommonActions.UndoDeltaSendFader]: ActionSchema<Faded<SendOptions>>
	[CommonActions.SetSendPanorama]: ActionSchema<Faded<SendSourcesOptions & { pan: number }>>
	[CommonActions.StoreSendPanorama]: ActionSchema<SendOptions>
	[CommonActions.RestoreSendPanorama]: ActionSchema<Faded<SendOptions>>
	[CommonActions.DeltaSendPanorama]: ActionSchema<Faded<SendOptions & { delta: number }>>
	[CommonActions.UndoDeltaSendPanorama]: ActionSchema<Faded<SendOptions>>
	[CommonActions.SetSendPanLink]: ActionSchema<SendSourcesOptions & { link: string }>
	[CommonActions.SetSendPreAlwaysOn]: ActionSchema<SendSourcesOptions & { pon: string }>
	[CommonActions.SetInsertOn]: ActionSchema<Sel & { insert: string; enable: string }>
}

export function createCommonActions(
	self: InstanceBaseExt<WingConfig>,
): CompanionActionDefinitions<CommonActionSchemas> {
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

	const strip = <O extends CompanionOptionValues>(param: StripParam, optionId: NoInfer<StringKeys<O>>) =>
		stripParam<O>(param, logger, optionId)

	const pickedSendPaths =
		(leaf: SendLeaf) =>
		(event: WithOptions<Partial<SendSourcesOptions>>, log: boolean): string[] => {
			const { commands, warning } = eachPickedSend(event, (src, dest) => sendLeafTarget(src, dest, leaf))
			if (log && warning) logger?.warn(warning)
			return commands.map(({ path }) => path)
		}

	const sendTarget =
		(leaf: SendLeaf) =>
		(event: WithOptions<Partial<SendSourcesOptions>>, log = true): string | undefined => {
			const { src, dest } = ActionUtil.GetSendSourceDestinationFieldsWithVariables(event)
			const cmd = sendSelPath(src, dest, leaf)
			if (cmd === undefined && log) logger?.warn(`Nothing sent: no send ${leaf} from ${src} to ${dest}`)
			return cmd
		}

	const setSendSwitch = async (
		event: WithOptions<Partial<SendSourcesOptions>>,
		leaf: 'plink' | 'pon',
		value: number,
	): Promise<void> => {
		const { commands, warning } = eachPickedSend(event, (src, dest) => sendLeafTarget(src, dest, leaf))
		if (warning) logger?.warn(warning)
		for (const { path } of commands) await send(path, value)
	}

	const eqBandTarget = (
		event: WithOptions<Partial<EqBand>>,
	): { cmd: string; parameter: EqBandParameter } | undefined => {
		const sel = ActionUtil.getStringWithVariables(event, 'sel')
		const band = ActionUtil.getStringWithVariables(event, 'band')
		const parameter = ActionUtil.getStringWithVariables(event, 'parameter') as EqBandParameter
		const target = parseStrip(sel)
		const cmd = target && eqBandPath(target, band, parameter)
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

	const family = {
		state,
		transitions,
		ensureLoaded,
		logger,
		onStoredChange: () => self.checkFeedbacks(FeedbackId.ChangedSinceStored),
	}
	const strips = [...allChannels, ...state.namedChoices.dcas]
	const inputs = [...state.namedChoices.channels, ...state.namedChoices.auxes]

	const gain = numericFamily<Sel, { gain: number }, { gain: number }>(family, {
		text: {
			set: { name: 'Set Gain', description: 'Set the input gain of a channel or aux.' },
			store: { name: 'Store Gain', description: 'Store the gain of a channel or aux.' },
			restore: { name: 'Restore Gain', description: 'Restore the gain of a channel or aux.' },
			delta: { name: 'Adjust Gain', description: 'Adjust the input gain of a channel or aux.' },
			undo: { name: 'Undo Gain Adjust', description: 'Undo the previous input gain adjustment on a channel or aux.' },
		},
		setTargetOptions: [GetDropdown('Channel', 'sel', inputs)],
		targetOptions: [GetDropdown('Selection', 'sel', inputs)],
		optionsToMonitorForSubscribe: ['sel'],
		path: strip('gain', 'sel'),
		valueId: 'gain',
		setFields: [GetNumberField('Gain (dB)', 'gain', -3.0, 45.5, 0.5, 0), ...FadeDurationChoice()],
		deltaFields: [GetNumberField('Gain (dB)', 'gain', -48.5, 48.5, 0.5, 0), ...FadeDurationChoice()],
		deltaOptionId: 'gain',
		mapLinearToDb: false,
		clamp: withinRange(-3, 45.5),
		learn: true,
		restoreSubscribes: false,
	})

	const fader = numericFamily<Sel, { level: number | string }, { delta: number }>(family, {
		text: {
			set: {
				name: 'Set Level',
				description: 'Set the fader level of a channel, aux, bus, dca, matrix or main to a value.',
			},
			store: { name: 'Store Level', description: 'Store the fader level of a channel, aux, bus, dca, matrix or main.' },
			restore: {
				name: 'Restore Level',
				description: 'Restore the fader level of a channel, aux, bus, dca, matrix or main.',
			},
			delta: {
				name: 'Adjust Fader Level',
				description: 'Adjust the level of a channel, aux, bus, dca, matrix or main.',
			},
			undo: {
				name: 'Undo Level Adjust',
				description: 'Undo the previous level adjustment on a channel, aux, bus, dca, matrix or main.',
			},
		},
		targetOptions: [GetDropdown('Selection', 'sel', strips)],
		optionsToMonitorForSubscribe: ['sel'],
		path: strip('fader', 'sel'),
		valueId: 'level',
		setFields: GetFaderInputField('level'),
		deltaFields: GetFaderDeltaInputField('delta', 'Adjust'),
		deltaOptionId: 'delta',
		mapLinearToDb: true,
		floor: -90,
		clamp: faderLevel,
		learn: true,
		restoreSubscribes: false,
	})

	const pan = numericFamily<Sel, { pan: number }, { pan: number }>(family, {
		text: {
			set: { name: 'Set Panorama', description: 'Set the panorama of a channel, aux, bus, matrix or main.' },
			store: { name: 'Store Panorama', description: 'Store the panorama of a channel, aux, bus, matrix or main.' },
			restore: {
				name: 'Restore Panorama',
				description: 'Restore the panorama of a channel, aux, bus, matrix or main.',
			},
			delta: { name: 'Adjust Panorama', description: 'Adjust the panorama of a channel, aux, bus, matrix or main.' },
			undo: {
				name: 'Undo Panorama Adjust',
				description: 'Undo the previous adjustment on the panorama of a channel, aux, bus, matrix or main.',
			},
		},
		targetOptions: [GetDropdown('Selection', 'sel', allChannels)],
		optionsToMonitorForSubscribe: ['sel'],
		path: strip('pan', 'sel'),
		valueId: 'pan',
		setFields: GetPanoramaSlider('pan'),
		deltaFields: GetPanoramaDeltaSlider('pan', 'Panorama'),
		deltaOptionId: 'pan',
		mapLinearToDb: false,
		clamp: withinRange(-100, 100),
		learn: true,
		restoreSubscribes: false,
	})

	const sendLevel = numericFamily<SendSourcesOptions, { level: number | string }, { delta: number }>(family, {
		text: {
			set: {
				name: 'Set Send Level',
				description: 'Set the level of the sends from one or more sources to a destination.',
			},
			store: {
				name: 'Store Send Level',
				description: 'Store the send level from a destination channel strip to a source',
			},
			restore: {
				name: 'Restore Send Level',
				description: 'Restore the send level from a destination channel strip to a source',
			},
			delta: {
				name: 'Adjust Send Level',
				description: 'Adjust the send level from a destination channel strip to a source',
			},
			undo: {
				name: 'Undo Send Level Adjust',
				description: 'Undo the previous send level adjustment from a destination channel strip to a source',
			},
		},
		targetOptions: GetSendSourceDestinationFields(allSendSources, sendDestinations),
		setTargetOptions: GetSendSourcesDestinationFields(allSendSources, sendDestinations),
		optionsToMonitorForSubscribe: ['src', 'dest'],
		path: (event, log) => {
			const { src, dest } = ActionUtil.GetSendSourceDestinationFieldsWithVariables(event)
			const invalid = log ? skipInvalidSend(src, dest) : ActionUtil.getInvalidSendWarning(src, dest) !== undefined
			return invalid ? undefined : sendTarget('lvl')(event, log)
		},
		setPaths: pickedSendPaths('lvl'),
		valueId: 'level',
		setFields: GetFaderInputField('level'),
		deltaFields: GetFaderDeltaInputField('delta', 'Adjust'),
		deltaOptionId: 'delta',
		mapLinearToDb: true,
		floor: -90,
		clamp: faderLevel,
		learn: false,
		restoreSubscribes: false,
	})

	const sendPanDestination = GetDropdown('To', 'dest', [...state.namedChoices.busses, ...state.namedChoices.matrices])
	const sendPanSetTargets = [GetSendSourcesDropdown(inputs), sendPanDestination]
	const sendPan = numericFamily<SendSourcesOptions, { pan: number }, { delta: number }>(family, {
		text: {
			set: {
				name: 'Set Send Panorama',
				description: 'Set the panorama of the sends from one or more channels or auxes to a bus or matrix.',
			},
			store: {
				name: 'Store Send Panorama',
				description: 'Store the panorama of a send from a channel or aux to a bus or matrix.',
			},
			restore: {
				name: 'Restore Send Panorama',
				description: 'Restore the panorama of a send from a channel or aux to a bus or matrix.',
			},
			delta: {
				name: 'Adjust Send Panorama',
				description: 'Adjust the panorama of a send from a channel or aux to a bus or matrix.',
			},
			undo: {
				name: 'Undo Send Panorama Adjust',
				description: 'Undo the panorama adjustment of a send from a channel or aux to a bus or matrix.',
			},
		},
		targetOptions: [GetDropdown('From', 'src', inputs), sendPanDestination],
		setTargetOptions: [GetSendSourcesDropdown(inputs), sendPanDestination],
		optionsToMonitorForSubscribe: ['src', 'dest'],
		path: sendTarget('pan'),
		setPaths: pickedSendPaths('pan'),
		valueId: 'pan',
		setFields: GetPanoramaSlider('pan'),
		deltaFields: GetPanoramaDeltaSlider('delta', 'Panorama'),
		deltaOptionId: 'delta',
		mapLinearToDb: false,
		clamp: withinRange(-100, 100),
		learn: true,
		restoreSubscribes: false,
	})
	const actions: CompanionActionDefinitions<CommonActionSchemas> = {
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
				const groupCmd = resolveSel(sel, 'mainConnectionGroup')
				const indexCmd = resolveSel(sel, 'mainConnectionIndex')
				if (groupCmd === undefined || indexCmd === undefined) {
					logger?.warn(`Nothing sent: ${sel || 'no selection'} has no input connection`)
					return
				}
				await send(groupCmd, group)
				await send(indexCmd, index)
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
				const groupCmd = resolveSel(sel, 'altConnectionGroup')
				const indexCmd = resolveSel(sel, 'altConnectionIndex')
				if (groupCmd === undefined || indexCmd === undefined) {
					logger?.warn(`Nothing sent: ${sel || 'no selection'} has no input connection`)
					return
				}
				await send(groupCmd, group)
				await send(indexCmd, index)
			},
		},
		[CommonActions.SetAutoSourceSwitch]: setter(send, {
			name: 'Set Auto Source Switch',
			description: 'Set whether a channel or aux follows the global switching between main and alt inputs',
			options: [
				GetDropdown('Channel', 'channel', inputs),
				GetDropdown('Auto Source Switch', 'auto_source', [
					getIdLabelPair('0', 'Individual'),
					getIdLabelPair('1', 'Global'),
					getIdLabelPair('-1', 'Toggle'),
				]),
			],
			path: strip('autoSourceSwitch', 'channel'),
			value: num('auto_source'),
		}),
		[CommonActions.SetMainAlt]: setter(send, {
			name: 'Set Channel/Aux Main/Alt',
			description: 'Set which input a channel or aux is using',
			options: [
				GetDropdown('Channel', 'channel', inputs),
				GetDropdown('Source', 'main_alt', [
					getIdLabelPair('0', 'Main'),
					getIdLabelPair('1', 'Alt'),
					getIdLabelPair('-1', 'Toggle'),
				]),
			],
			path: strip('altSource', 'channel'),
			value: num('main_alt'),
		}),
		[CommonActions.SetScribbleLight]: setter(send, {
			name: 'Set Scribble Light',
			description: 'Set the scribble light state of a channel, aux, bus, dca, matrix, or main.',
			options: [GetDropdown('Selection', 'sel', strips), GetOnOffToggleDropdown('led', 'Scribble Light', true)],
			path: strip('scribbleLight', 'sel'),
			value: num('led'),
		}),
		[CommonActions.SetScribbleLightColor]: setter(send, {
			name: 'Set Scribble Light Color',
			description: 'Set the scribble light color of a channel, aux, bus, dca, matrix, or main.',
			options: [GetDropdown('Selection', 'sel', strips), GetColorDropdown('color', 'Color')],
			path: strip('color', 'sel'),
			value: (event) => ActionUtil.getNumber(event, 'color'),
		}),
		[CommonActions.SetName]: setter(send, {
			name: 'Set Name',
			description: 'Set the name of a channel, aux, bus, dca, matrix, main, or a mutegroup.',
			options: [
				GetDropdown('Selection', 'sel', [...strips, ...state.namedChoices.mutegroups]),
				getTextField('Name', 'name'),
			],
			path: strip('name', 'sel'),
			value: str('name'),
		}),
		[CommonActions.SetIcon]: setter(send, {
			name: 'Set Channel Icon',
			description: 'Set the icon displayed for a channel.',
			options: [GetDropdown('Selection', 'sel', strips), GetDropdown('Icon', 'icon', getIconChoices())],
			path: strip('icon', 'sel'),
			value: num('icon'),
		}),
		////////////////////////////////////////////////////////////////
		// Gain
		////////////////////////////////////////////////////////////////
		[CommonActions.SetGain]: gain.set,
		[CommonActions.StoreGain]: gain.store,
		[CommonActions.RestoreGain]: gain.restore,
		[CommonActions.DeltaGain]: gain.delta,
		[CommonActions.UndoDeltaGain]: gain.undo,
		////////////////////////////////////////////////////////////////
		// NORMAL
		////////////////////////////////////////////////////////////////
		[CommonActions.SetMute]: setter(send, {
			name: 'Set Mute',
			description: 'Set the mute state of a channel, aux, bus, dca, matrix or main.',
			options: [
				GetDropdown('Selection', 'sel', [...strips, ...state.namedChoices.mutegroups]),
				GetMuteDropdown('mute', 'Mute', true),
			],
			path: strip('mute', 'sel'),
			value: num('mute'),
		}),
		////////////////////////////////////////////////////////////////
		// Fader
		////////////////////////////////////////////////////////////////
		[CommonActions.SetFader]: fader.set,
		[CommonActions.StoreFader]: fader.store,
		[CommonActions.RestoreFader]: fader.restore,
		[CommonActions.DeltaFader]: fader.delta,
		[CommonActions.UndoDeltaFader]: fader.undo,

		////////////////////////////////////////////////////////////////
		// Panorama
		////////////////////////////////////////////////////////////////
		[CommonActions.SetPanorama]: pan.set,
		[CommonActions.StorePanorama]: pan.store,
		[CommonActions.RestorePanorama]: pan.restore,
		[CommonActions.DeltaPanorama]: pan.delta,
		[CommonActions.UndoDeltaPanorama]: pan.undo,
		////////////////////////////////////////////////////////////////
		// Solo
		////////////////////////////////////////////////////////////////
		[CommonActions.SetSolo]: setter(send, {
			name: 'Set Solo',
			description: 'Set the solo state for a channel, aux, bux, matrix or main',
			options: [GetDropdown('Selection', 'sel', strips), GetOnOffToggleDropdown('solo', 'Solo', true)],
			path: strip('solo', 'sel'),
			value: num('solo'),
		}),
		[CommonActions.ClearSolo]: {
			name: 'Clear Solo',
			description: 'Clear the Solo from all channels, auxes, busses, matrices and mains.',
			options: [],
			callback: async (_) => {
				for (const channel of allChannels) {
					const cmd = resolveSel(channel.id as string, 'solo')
					if (cmd !== undefined) await send(cmd, 0)
				}
			},
		},
		////////////////////////////////////////////////////////////////
		// Delay
		////////////////////////////////////////////////////////////////
		[CommonActions.SetDelay]: setter(send, {
			name: 'Set Delay',
			description: 'Set the on-state of the delay of a channel, bus, matrix or main.',
			options: [
				GetDropdown('Selection', 'sel', [
					...state.namedChoices.channels,
					...state.namedChoices.matrices,
					...state.namedChoices.busses,
					...state.namedChoices.mains,
				]),
				GetOnOffToggleDropdown('delay', 'Delay', true),
			],
			path: strip('delayOn', 'sel'),
			value: num('delay'),
		}),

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
				const modeCmd = resolveSel(sel, 'delayMode')
				const amountCmd = resolveSel(sel, 'delayAmount')
				if (modeCmd === undefined || amountCmd === undefined) {
					logger?.warn(`Nothing sent: ${sel || 'no selection'} has no delay`)
					return
				}
				await send(modeCmd, mode)
				switch (mode) {
					case 'M':
						await send(amountCmd, ActionUtil.getNumber(event, 'amount_m'), true)
						break
					case 'FT':
						await send(amountCmd, ActionUtil.getNumber(event, 'amount_ft'), true)
						break
					case 'MS':
						await send(amountCmd, ActionUtil.getNumber(event, 'amount_ms'), true)
						break
					case 'SMP':
						await send(amountCmd, ActionUtil.getNumber(event, 'amount_samples'), true)
						break
				}
			},
		},
		////////////////////////////////////////////////////////////////
		// Gate
		////////////////////////////////////////////////////////////////
		[CommonActions.SetGateOn]: setter(send, {
			name: 'Set Gate On',
			description: 'Set the on-state of a gate on a channel',
			options: [
				GetDropdown('Selection', 'sel', state.namedChoices.channels),
				GetOnOffToggleDropdown('enable', 'Enable', true),
			],
			path: strip('gateOn', 'sel'),
			value: num('enable'),
		}),
		////////////////////////////////////////////////////////////////
		// EQ
		////////////////////////////////////////////////////////////////
		[CommonActions.SetEqOn]: setter(send, {
			name: 'Set EQ On',
			description: 'Set the on-state of an EQ on a channel, bus, aux, matrix or main.',
			options: [GetDropdown('Selection', 'sel', allChannels), GetOnOffToggleDropdown('enable', 'Enable', true)],
			path: strip('eqOn', 'sel'),
			value: num('enable'),
		}),
		[CommonActions.SetEqBand]: {
			name: 'Set EQ Band',
			description: 'Set a parameter of a WING EQ band on a channel, aux, bus, matrix or main.',
			options: [
				GetDropdown('Selection', 'sel', allChannels),
				GetDropdown('Band', 'band', EqBandChoices),
				{ ...GetDropdown('Parameter', 'parameter', EqBandParameterChoices), disableAutoExpression: true },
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
			description: 'Adjust a parameter of a WING EQ band of a channel, aux, bus, matrix or main.',
			options: [
				GetDropdown('Selection', 'sel', allChannels),
				GetDropdown('Band', 'band', EqBandChoices),
				{ ...GetDropdown('Parameter', 'parameter', EqBandParameterChoices), disableAutoExpression: true },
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
		[CommonActions.SetDynamicsOn]: setter(send, {
			name: 'Set Dynamics On',
			description: 'Set the on-state of dynamics on a channel, bus, aux, matrix or main.',
			options: [GetDropdown('Selection', 'sel', allChannels), GetOnOffToggleDropdown('enable', 'Enable', true)],
			path: strip('dynamicsOn', 'sel'),
			value: num('enable'),
		}),
		////////////////////////////////////////////////////////////////
		// Send Fader
		////////////////////////////////////////////////////////////////
		[CommonActions.SetSendFader]: sendLevel.set,
		[CommonActions.StoreSendFader]: sendLevel.store,
		[CommonActions.RestoreSendFader]: sendLevel.restore,
		[CommonActions.DeltaSendFader]: sendLevel.delta,
		[CommonActions.UndoDeltaSendFader]: sendLevel.undo,
		[CommonActions.SetSendMute]: {
			name: 'Set Send Mute',
			description: 'Set the mute state of the sends from one or more sources to a destination.',
			options: [
				...GetSendSourcesDestinationFields(allSendSources, sendDestinations),
				GetMuteDropdown('mute', 'Mute', true),
			],
			callback: async (event) => {
				let val = ActionUtil.getNumberWithVariables(event, 'mute')
				// Mute states are inverted for sends
				if (val != -1) {
					val = val == 0 ? 1 : 0
				}
				for (const cmd of pickedSendPaths('on')(event, true)) await send(cmd, val)
			},
		},
		[CommonActions.SetSendTap]: {
			name: 'Set Send Tap',
			description: 'Set where the sends from one or more sources tap their signal.',
			options: [...GetSendSourcesDestinationFields(allSendSources, sendDestinations), GetSendTapDropdown()],
			callback: async (event) => {
				const tap = ActionUtil.getStringWithVariables(event, 'tap')
				const { commands, warning } = eachPickedSend(event, (src, dest) => sendTapCommand(src, dest, tap))
				if (warning) logger?.warn(warning)
				for (const { path, value } of commands) await send(path, value)
			},
		},
		////////////////////////////////////////////////////////////////
		// Send Panorama
		////////////////////////////////////////////////////////////////
		[CommonActions.SetSendPanorama]: sendPan.set,
		[CommonActions.StoreSendPanorama]: sendPan.store,
		[CommonActions.RestoreSendPanorama]: sendPan.restore,
		[CommonActions.DeltaSendPanorama]: sendPan.delta,
		[CommonActions.UndoDeltaSendPanorama]: sendPan.undo,
		[CommonActions.SetSendPanLink]: {
			name: 'Set Send Pan Link',
			description: 'Set the pan link of the sends from one or more channels or auxes to a bus or matrix.',
			options: [...sendPanSetTargets, GetSendPanLinkDropdown('link')],
			callback: async (event) => {
				await setSendSwitch(event, 'plink', ActionUtil.getNumberWithVariables(event, 'link'))
			},
		},
		[CommonActions.SetSendPreAlwaysOn]: {
			name: 'Set Send Pre Always On',
			description: 'Set the pre always on switch of the sends from one or more channels or auxes to a bus or matrix.',
			options: [...sendPanSetTargets, GetOnOffToggleDropdown('pon', 'Pre Always On', true)],
			callback: async (event) => {
				await setSendSwitch(event, 'pon', ActionUtil.getNumberWithVariables(event, 'pon'))
			},
		},
		[CommonActions.SetInsertOn]: {
			name: 'Set Insert On',
			description: 'Set the on-state of an insert for a channel, aux, bus, matrix or main.',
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
				if (insert.includes('pre')) {
					const cmd = resolveSel(sel, 'preInsertOn')
					if (cmd === undefined) return
					const currentVal = StateUtil.getBooleanFromState(cmd, state)
					if (val < 2) {
						await send(cmd, val)
					} else {
						await send(cmd, Number(!currentVal))
					}
				}
				if (insert.includes('post')) {
					const cmd = resolveSel(sel, 'postInsertOn')
					if (cmd === undefined) return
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
				if (insert.includes('pre')) {
					const cmd = resolveSel(sel, 'preInsertOn')
					if (cmd !== undefined) ensureLoaded(cmd)
				}
				if (insert.includes('post')) {
					const cmd = resolveSel(sel, 'postInsertOn')
					if (cmd !== undefined) ensureLoaded(cmd)
				}
			},
			optionsToMonitorForSubscribe: ['insert', 'sel'],
		},
	}

	return actions
}
