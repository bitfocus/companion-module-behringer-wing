import type { CompanionFeedbackDefinitions, CompanionFeedbackInfo } from '@companion-module/base'
import { combineRgb } from '@companion-module/base'
import type { InstanceBaseExt } from '../types.js'
import type { WingConfig } from '../config.js'
import {
	GetCheckbox,
	GetDropdown,
	GetMuteDropdown,
	GetNumberField,
	GetSendPanLinkDropdown,
	GetSendSourceDestinationFields,
	GetSendTapDropdown,
} from '../choices/common.js'
import { getIdLabelPair } from '../choices/utils.js'
import { getMonitorOptions } from '../choices/config.js'
import * as ActionUtil from '../actions/utils.js'
import { mainAssignSelPath, resolveSel, sendSelPath, sendTapSelPath, type StripParam } from '../paths/index.js'
import { ConfigurationCommands } from '../commands/config.js'
import { StateUtil } from '../state/index.js'
import {
	createAdvancedFeedback,
	createFeedback,
	FeedbackId,
	getFeedbackContext,
	stateMatchesNumberOption,
} from './utils.js'
import { stripLookStyle } from './strip-look.js'

// Matches the console's 0.1 dB display step, so a level shown as "-10.0" counts as equal to -10
const LEVEL_TOLERANCE_DB = 0.05
// The console reports a fully closed fader as -oo, and the state stores it as -140
const FADER_DOWN_DB = -140

export function levelsEqual(a: number, b: number): boolean {
	const aDown = a <= FADER_DOWN_DB
	const bDown = b <= FADER_DOWN_DB
	return aDown || bDown ? aDown && bDown : Math.abs(a - b) <= LEVEL_TOLERANCE_DB
}

function compareLevel(level: number, comparison: string, threshold: number): boolean {
	const down = level <= FADER_DOWN_DB
	const thresholdDown = threshold <= FADER_DOWN_DB
	const equal = levelsEqual(level, threshold)
	const below = down ? !thresholdDown : !thresholdDown && level < threshold
	switch (comparison) {
		case 'eq':
			return equal
		case 'ne':
			return !equal
		case 'gt':
			return !equal && !below
		case 'ge':
			return equal || !below
		case 'lt':
			return !equal && below
		case 'le':
			return equal || below
		default:
			return false
	}
}

const levelComparisonOptions = [
	GetDropdown(
		'Comparison',
		'comparison',
		[
			getIdLabelPair('eq', 'Equal'),
			getIdLabelPair('ne', 'Not equal'),
			getIdLabelPair('gt', 'Greater than'),
			getIdLabelPair('ge', 'Greater or equal'),
			getIdLabelPair('lt', 'Less than'),
			getIdLabelPair('le', 'Less or equal'),
			getIdLabelPair('unity', 'At unity (0 dB)'),
			getIdLabelPair('down', 'At -oo'),
		],
		'gt',
		'Equal and At unity allow a difference of up to 0.05 dB',
	),
	GetNumberField(
		'Level (dB)',
		'level',
		-144,
		10,
		0.1,
		0,
		true,
		'-144 dB means the fader is fully down. Not used by At unity and At -oo',
	),
]

const PROCESSES = {
	gate: { label: 'Gate', param: 'gateOn' },
	dynamics: { label: 'Dynamics', param: 'dynamicsOn' },
	eq: { label: 'EQ', param: 'eqOn' },
	lowCut: { label: 'Low cut', param: 'lowCutOn' },
	highCut: { label: 'High cut', param: 'highCutOn' },
	phase: { label: 'Phase invert', param: 'phaseInvert' },
	phantom: { label: '48V phantom', param: 'phantom' },
} as const satisfies Record<string, { label: string; param: StripParam }>

function getProcessCommand(event: CompanionFeedbackInfo): { cmd: string } | { warning: string } {
	const id = ActionUtil.getStringWithVariables(event, 'process')
	const sel = ActionUtil.getStringWithVariables(event, 'sel')
	const process = Object.hasOwn(PROCESSES, id) ? PROCESSES[id as keyof typeof PROCESSES] : undefined
	if (!process) return { warning: `Processing On: unknown process "${id}"` }
	const cmd = resolveSel(sel, process.param)
	return cmd ? { cmd } : { warning: `Processing On: "${sel}" has no ${process.label}` }
}

// Prefer the shown colour and name, so a linked source's look counts
function getStripLookPaths(sel: string, show: string): { color?: string; name?: string } {
	return {
		color: show === 'name' ? undefined : (resolveSel(sel, 'shownColor') ?? resolveSel(sel, 'color')),
		name: show === 'color' ? undefined : (resolveSel(sel, 'shownName') ?? resolveSel(sel, 'name')),
	}
}

/** Level path for a Fader Level selection: a strip, a matrix direct input or a monitor. */
function getFaderLevelCommand(sel: string): string | undefined {
	if (sel.endsWith('/dir')) return resolveSel(sel.slice(0, -'/dir'.length), 'directInputLevel')
	const monitor = /^\/cfg\/mon\/(\d+)$/.exec(sel)
	if (monitor) return ConfigurationCommands.MonitorLevel(Number(monitor[1]))
	return resolveSel(sel, 'fader')
}

export function createCommonFeedbacks(self: InstanceBaseExt<WingConfig>): CompanionFeedbackDefinitions {
	const ctx = getFeedbackContext(self)
	const { state } = ctx

	const allChannels = [
		...state.namedChoices.channels,
		...state.namedChoices.auxes,
		...state.namedChoices.busses,
		...state.namedChoices.matrices,
		...state.namedChoices.mains,
	]

	const allChannelsAndDcas = [...allChannels, ...state.namedChoices.dcas]

	const allSendSources = [
		...state.namedChoices.channels,
		...state.namedChoices.auxes,
		...state.namedChoices.busses,
		...state.namedChoices.mains,
	]

	const sendDestinations = [...state.namedChoices.busses, ...state.namedChoices.mains, ...state.namedChoices.matrices]

	// Warn once per feedback, not on every check
	const loggedSendWarnings = new Map<string, string>()
	const loggedProcessWarnings = new Map<string, string>()
	const loggedMainAssignWarnings = new Map<string, string>()

	// Also logs a missing send's warning, once per change
	const isValidSend = (event: CompanionFeedbackInfo): boolean => {
		const { src, dest } = ActionUtil.GetSendSourceDestinationFieldsWithVariables(event)
		const warning = ActionUtil.getInvalidSendWarning(src, dest)
		if (!warning) {
			loggedSendWarnings.delete(event.id)
			return true
		}
		if (loggedSendWarnings.get(event.id) !== warning) self.logger?.warn(warning)
		loggedSendWarnings.set(event.id, warning)
		return false
	}

	const mainAssignSources = [...state.namedChoices.channels, ...state.namedChoices.auxes, ...state.namedChoices.busses]

	const sendPanTargets = [
		GetDropdown('From', 'src', [...state.namedChoices.channels, ...state.namedChoices.auxes]),
		GetDropdown('To', 'dest', [...state.namedChoices.busses, ...state.namedChoices.matrices]),
	]

	/** A send without `leaf` reads as false and warns once per change of the feedback's send. */
	const sendSwitchFeedback = (leaf: 'plink' | 'pon', label: string, option: string) => ({
		paths: (event: CompanionFeedbackInfo): string[] => {
			const { src, dest } = ActionUtil.GetSendSourceDestinationFieldsWithVariables(event)
			const cmd = sendSelPath(src, dest, leaf)
			return cmd ? [cmd] : []
		},
		callback: (event: CompanionFeedbackInfo, [cmd]: string[]): boolean => {
			if (cmd === undefined) {
				const { src, dest } = ActionUtil.GetSendSourceDestinationFieldsWithVariables(event)
				const warning = `${label} skipped: the send from ${ActionUtil.describeSendNode(src)} to ${ActionUtil.describeSendNode(dest)} has none`
				if (loggedSendWarnings.get(event.id) !== warning) self.logger?.warn(warning)
				loggedSendWarnings.set(event.id, warning)
				return false
			}
			loggedSendWarnings.delete(event.id)
			return stateMatchesNumberOption(state, event, cmd, option)
		},
	})

	const faderLevelChoices = [
		...allChannelsAndDcas,
		...state.namedChoices.matrices.map((m) => getIdLabelPair(`${m.id}/dir`, `${m.label} Direct Input`)),
		...getMonitorOptions().map((m) => getIdLabelPair(`/cfg/mon/${m.id}`, m.label)),
	]

	const stateMatchesLevelOptions = (event: CompanionFeedbackInfo, cmd: string | undefined): boolean => {
		if (!cmd) return false
		const level = StateUtil.getNumberFromState(cmd, state)
		if (level === undefined) return false
		const comparison = ActionUtil.getStringWithVariables(event, 'comparison')
		if (comparison === 'unity') return compareLevel(level, 'eq', 0)
		if (comparison === 'down') return compareLevel(level, 'eq', FADER_DOWN_DB)
		const threshold = ActionUtil.getNumberWithVariables(event, 'level', NaN)
		if (isNaN(threshold)) return false
		return compareLevel(level, comparison, threshold)
	}

	return {
		[FeedbackId.Mute]: createFeedback(ctx, {
			type: 'boolean',
			name: 'Mute',
			description: "React to a change in a channel's mute state, optionally including DCA and mute group mutes",
			options: [
				GetDropdown('Selection', 'sel', [...allChannelsAndDcas, ...state.namedChoices.mutegroups]),
				GetMuteDropdown('mute', 'State', false),
				GetCheckbox(
					'Include DCA and mute group mutes',
					'include_dca_mgrp',
					false,
					'Also count the strip as muted while a DCA or mute group mutes it. Has no effect on DCAs and mute groups.',
				),
			],
			defaultStyle: { bgcolor: combineRgb(0, 255, 0), color: combineRgb(0, 0, 0) },
			paths: (event) => {
				const sel = ActionUtil.getStringWithVariables(event, 'sel')
				const effective = event.options.include_dca_mgrp === true ? resolveSel(sel, 'effectiveMute') : undefined
				const cmd = effective ?? resolveSel(sel, 'mute')
				return cmd ? [cmd] : []
			},
			callback: (event, [cmd]) => {
				if (cmd === undefined) return false
				if (!cmd.endsWith('/$mute')) return stateMatchesNumberOption(state, event, cmd, 'mute')
				const muted = StateUtil.getNumberFromState(cmd, state)
				if (muted === undefined) return false
				return (muted > 0 ? 1 : 0) === ActionUtil.getNumberWithVariables(event, 'mute')
			},
		}),
		[FeedbackId.SendMute]: createFeedback(ctx, {
			type: 'boolean',
			name: 'Send Mute',
			description: "React to a change in a channel's send mute state",
			options: [
				...GetSendSourceDestinationFields(allSendSources, sendDestinations),
				GetMuteDropdown('mute', 'Mute', false),
			],
			defaultStyle: { bgcolor: combineRgb(0, 255, 0), color: combineRgb(0, 0, 0) },
			paths: (event) => {
				const { src, dest } = ActionUtil.GetSendSourceDestinationFieldsWithVariables(event)
				if (ActionUtil.getInvalidSendWarning(src, dest)) return []
				const cmd = sendSelPath(src, dest, 'on')
				return cmd ? [cmd] : []
			},
			callback: (event, [cmd]) => {
				if (!isValidSend(event)) return false
				if (cmd === undefined) return false
				let val = ActionUtil.getNumberWithVariables(event, 'mute')
				// Mute states are inverted for sends
				if (val != -1) {
					val = val == 0 ? 1 : 0
				}
				const currentValue = StateUtil.getNumberFromState(cmd, state)
				return typeof currentValue === 'number' && currentValue == val
			},
		}),
		[FeedbackId.FaderLevel]: createFeedback(ctx, {
			type: 'boolean',
			name: 'Fader Level',
			description:
				'React to a strip, matrix direct input or monitor level compared to a level in dB, or at unity or -oo',
			options: [GetDropdown('Selection', 'sel', faderLevelChoices), ...levelComparisonOptions],
			defaultStyle: { bgcolor: combineRgb(0, 255, 0), color: combineRgb(0, 0, 0) },
			paths: (event) => {
				const cmd = getFaderLevelCommand(ActionUtil.getStringWithVariables(event, 'sel'))
				return cmd ? [cmd] : []
			},
			callback: (event, [cmd]) => stateMatchesLevelOptions(event, cmd),
		}),
		[FeedbackId.SendLevel]: createFeedback(ctx, {
			type: 'boolean',
			name: 'Send Level',
			description: "React to a send's level compared to a level in dB, or at unity or -oo",
			options: [...GetSendSourceDestinationFields(allSendSources, sendDestinations), ...levelComparisonOptions],
			defaultStyle: { bgcolor: combineRgb(0, 255, 0), color: combineRgb(0, 0, 0) },
			paths: (event) => {
				const { src, dest } = ActionUtil.GetSendSourceDestinationFieldsWithVariables(event)
				if (ActionUtil.getInvalidSendWarning(src, dest)) return []
				const cmd = sendSelPath(src, dest, 'lvl')
				return cmd ? [cmd] : []
			},
			callback: (event, [cmd]) => {
				if (!isValidSend(event)) return false
				return stateMatchesLevelOptions(event, cmd)
			},
		}),
		[FeedbackId.FadeRunning]: createFeedback(ctx, {
			type: 'boolean',
			name: 'Fade Running',
			description: 'React while a fade started by this module is running on a fader or send',
			options: [
				{
					...GetDropdown(
						'Target',
						'target',
						[getIdLabelPair('any', 'Any fade'), getIdLabelPair('fader', 'Fader'), getIdLabelPair('send', 'Send')],
						'fader',
					),
					disableAutoExpression: true,
				},
				{ ...GetDropdown('Selection', 'sel', faderLevelChoices), isVisibleExpression: `$(options:target) == 'fader'` },
				...GetSendSourceDestinationFields(allSendSources, sendDestinations).map((field) => ({
					...field,
					isVisibleExpression: `$(options:target) == 'send'`,
				})),
			],
			defaultStyle: { bgcolor: combineRgb(255, 255, 0), color: combineRgb(0, 0, 0) },
			// Fades are tracked by the module, not reported by the desk
			paths: () => [],
			callback: (event) => {
				const target = ActionUtil.getStringWithVariables(event, 'target')
				if (target === 'any') return self.transitions.isRunning()
				if (target === 'send') {
					const { src, dest } = ActionUtil.GetSendSourceDestinationFieldsWithVariables(event)
					const cmd = sendSelPath(src, dest, 'lvl')
					return cmd !== undefined && self.transitions.isRunning(cmd)
				}
				const cmd = getFaderLevelCommand(ActionUtil.getStringWithVariables(event, 'sel'))
				return cmd !== undefined && self.transitions.isRunning(cmd)
			},
		}),
		[FeedbackId.SendTap]: createFeedback(ctx, {
			type: 'boolean',
			name: 'Send Tap',
			description: 'React to the point a send taps its signal from',
			options: [...GetSendSourceDestinationFields(allSendSources, sendDestinations), GetSendTapDropdown()],
			defaultStyle: { bgcolor: combineRgb(0, 255, 0), color: combineRgb(0, 0, 0) },
			paths: (event) => {
				const { src, dest } = ActionUtil.GetSendSourceDestinationFieldsWithVariables(event)
				if (ActionUtil.getInvalidSendWarning(src, dest)) return []
				const tap = sendTapSelPath(src, dest)
				return tap ? [tap.path] : []
			},
			callback: (event, [cmd]) => {
				if (!isValidSend(event) || cmd === undefined) return false
				const tap = ActionUtil.getStringWithVariables(event, 'tap')
				if (cmd.endsWith('/mode')) return StateUtil.getStringFromState(cmd, state) === tap
				const pre = StateUtil.getNumberFromState(cmd, state)
				if (pre === undefined) return false
				return tap === (pre ? 'PRE' : 'POST')
			},
		}),
		[FeedbackId.SendPanLink]: createFeedback(ctx, {
			type: 'boolean',
			name: 'Send Pan Link',
			description: "React to whether a send has its own pan or follows the strip's pan, straight or mirrored",
			options: [...sendPanTargets, GetSendPanLinkDropdown('link')],
			defaultStyle: { bgcolor: combineRgb(0, 255, 0), color: combineRgb(0, 0, 0) },
			...sendSwitchFeedback('plink', 'Send Pan Link', 'link'),
		}),
		[FeedbackId.SendPreAlwaysOn]: createFeedback(ctx, {
			type: 'boolean',
			name: 'Send Pre Always On',
			description: "React to a send's pre always on switch",
			options: [
				...sendPanTargets,
				GetDropdown('Pre Always On', 'pon', [getIdLabelPair('1', 'On'), getIdLabelPair('0', 'Off')]),
			],
			defaultStyle: { bgcolor: combineRgb(0, 255, 0), color: combineRgb(0, 0, 0) },
			...sendSwitchFeedback('pon', 'Send Pre Always On', 'pon'),
		}),
		[FeedbackId.Solo]: createFeedback(ctx, {
			type: 'boolean',
			name: 'Solo',
			description: "React to a change in a channel's solo state",
			options: [
				GetDropdown('Selection', 'sel', [
					getIdLabelPair('any', 'Any'),
					getIdLabelPair('all', 'All'),
					...allChannelsAndDcas,
				]),
				GetDropdown('Solo', 'solo', [getIdLabelPair('1', 'On'), getIdLabelPair('0', 'Off')]),
			],
			defaultStyle: { bgcolor: combineRgb(255, 255, 0), color: combineRgb(0, 0, 0) },
			paths: (event) => {
				const sel = ActionUtil.getStringWithVariables(event, 'sel')
				if (sel == 'any' || sel == 'all') {
					return allChannelsAndDcas.flatMap((s) => resolveSel(s.id as string, 'solo') ?? [])
				}
				const cmd = resolveSel(sel, 'solo')
				return cmd ? [cmd] : []
			},
			callback: (event, cmds) => {
				const sel = ActionUtil.getStringWithVariables(event, 'sel')
				const solo = ActionUtil.getNumberWithVariables(event, 'solo')
				const isSolo = (cmd: string): boolean => StateUtil.getNumberFromState(cmd, state) == solo
				if (sel == 'any') return cmds.some(isSolo)
				if (sel == 'all') return cmds.every(isSolo)
				if (cmds.length === 0) return false
				const currentValue = StateUtil.getNumberFromState(cmds[0], state)
				return typeof currentValue === 'number' && currentValue == solo
			},
		}),
		[FeedbackId.StripLook]: createAdvancedFeedback(ctx, {
			type: 'advanced',
			name: 'Strip Look',
			description: "Show a strip's console colour and name on the button",
			options: [
				GetDropdown('Selection', 'sel', allChannelsAndDcas),
				{
					...GetDropdown('Show', 'show', [
						getIdLabelPair('both', 'Colour and name'),
						getIdLabelPair('color', 'Colour only'),
						getIdLabelPair('name', 'Name only'),
					]),
					disableAutoExpression: true,
				},
				{
					...GetCheckbox(
						'Set text colour',
						'textColor',
						true,
						'Black or white text, whichever reads better on the colour',
					),
					isVisibleExpression: `$(options:show) != "name"`,
				},
			],
			affectedProperties: ['bgcolor', 'color', 'text'],
			paths: (event) => {
				const { color, name } = getStripLookPaths(
					ActionUtil.getStringWithVariables(event, 'sel'),
					ActionUtil.getStringWithVariables(event, 'show'),
				)
				return [color, name].filter((p) => p !== undefined)
			},
			callback: (event) => {
				const show = ActionUtil.getStringWithVariables(event, 'show')
				const { color, name } = getStripLookPaths(ActionUtil.getStringWithVariables(event, 'sel'), show)
				const colorIndex = color === undefined ? undefined : StateUtil.getNumberFromState(color, state)
				return stripLookStyle(
					colorIndex === undefined ? undefined : Math.round(colorIndex),
					name === undefined ? undefined : StateUtil.getStringFromState(name, state),
					show,
					// Buttons saved before the option existed have no value and keep setting the text colour
					event.options.textColor !== false,
				)
			},
		}),
		[FeedbackId.InsertOn]: createFeedback(ctx, {
			type: 'boolean',
			name: 'Insert On',
			description: 'React to a change for an insert on a channel, aux, bus, matrix or main.',
			options: [
				GetDropdown('Insert', 'insert', [
					getIdLabelPair('pre', 'Pre-Insert'),
					getIdLabelPair('post', 'Post-Insert'),
					getIdLabelPair('both', 'Both'),
					getIdLabelPair('either', 'Either'),
				]),
				GetDropdown('Selection', 'sel', [...allChannels]),
				GetDropdown('On/Off', 'on', [getIdLabelPair('1', 'On'), getIdLabelPair('0', 'Off')]),
			],
			defaultStyle: { bgcolor: combineRgb(255, 0, 0), color: combineRgb(0, 0, 0) },
			paths: (event) => {
				const sel = ActionUtil.getStringWithVariables(event, 'sel')
				return [resolveSel(sel, 'preInsertOn'), resolveSel(sel, 'postInsertOn')].filter((p) => p !== undefined)
			},
			callback: (event) => {
				const sel = ActionUtil.getStringWithVariables(event, 'sel')
				const insert = ActionUtil.getStringWithVariables(event, 'insert')
				const on = ActionUtil.getNumberWithVariables(event, 'on')
				// Auxes have no post-insert, so a missing path reads as off
				const isOn = (cmd: string | undefined): boolean =>
					(cmd === undefined ? 0 : (StateUtil.getNumberFromState(cmd, state) ?? 0)) == on

				const preOn = isOn(resolveSel(sel, 'preInsertOn'))
				const postOn = isOn(resolveSel(sel, 'postInsertOn'))

				if (insert === 'pre') return preOn
				if (insert === 'post') return postOn
				if (insert === 'both') return preOn && postOn
				if (insert === 'either') return preOn || postOn
				return false
			},
		}),
		[FeedbackId.MainAssign]: createFeedback(ctx, {
			type: 'boolean',
			name: 'Main Assign',
			description: 'React to the assignment of a channel, aux or bus to a main',
			options: [
				GetDropdown('Selection', 'sel', mainAssignSources),
				GetDropdown('Main', 'main', state.namedChoices.mains),
			],
			defaultStyle: { bgcolor: combineRgb(0, 255, 0), color: combineRgb(0, 0, 0) },
			paths: (event) => {
				const cmd = mainAssignSelPath(
					ActionUtil.getStringWithVariables(event, 'sel'),
					ActionUtil.getStringWithVariables(event, 'main'),
				)
				return cmd ? [cmd] : []
			},
			callback: (event, [cmd]) => {
				if (cmd === undefined) {
					const sel = ActionUtil.getStringWithVariables(event, 'sel')
					const main = ActionUtil.getStringWithVariables(event, 'main')
					const warning = `Main Assign ${sel} → ${main} skipped: only channels, auxes and buses can be assigned to mains 1 to 4`
					if (loggedMainAssignWarnings.get(event.id) !== warning) self.logger?.warn(warning)
					loggedMainAssignWarnings.set(event.id, warning)
					return false
				}
				loggedMainAssignWarnings.delete(event.id)
				return StateUtil.getNumberFromState(cmd, state) === 1
			},
		}),
		[FeedbackId.StripAudible]: createFeedback(ctx, {
			type: 'boolean',
			name: 'Strip Audible',
			description:
				'React to whether a channel, aux or bus can be heard on a main: unmuted (also by DCAs and mute groups), fader above -oo and assigned to the main',
			options: [
				GetDropdown('Selection', 'sel', mainAssignSources),
				GetDropdown('Main', 'main', state.namedChoices.mains),
				GetCheckbox('Invert', 'invert', false, 'Be true while the strip is not audible'),
			],
			defaultStyle: { bgcolor: combineRgb(0, 255, 0), color: combineRgb(0, 0, 0) },
			paths: (event) => {
				const sel = ActionUtil.getStringWithVariables(event, 'sel')
				const assign = mainAssignSelPath(sel, ActionUtil.getStringWithVariables(event, 'main'))
				// $mute and $fdr already include DCA and mute group effects, so membership needs no tracking here
				const mute = resolveSel(sel, 'effectiveMute')
				const fader = resolveSel(sel, 'effectiveFader')
				return assign && mute && fader ? [mute, fader, assign] : []
			},
			callback: (event, [mute, fader, assign]) => {
				const invert = event.options.invert === true
				if (assign === undefined) {
					const sel = ActionUtil.getStringWithVariables(event, 'sel')
					const main = ActionUtil.getStringWithVariables(event, 'main')
					const warning = `Strip Audible ${sel} → ${main} skipped: only channels, auxes and buses can be assigned to mains 1 to 4`
					if (loggedMainAssignWarnings.get(event.id) !== warning) self.logger?.warn(warning)
					loggedMainAssignWarnings.set(event.id, warning)
					return false
				}
				loggedMainAssignWarnings.delete(event.id)
				const muted = StateUtil.getNumberFromState(mute, state)
				const level = StateUtil.getNumberFromState(fader, state)
				const assigned = StateUtil.getNumberFromState(assign, state)
				if (muted === undefined || level === undefined || assigned === undefined) return false
				const audible = muted === 0 && level > FADER_DOWN_DB && assigned === 1
				return audible !== invert
			},
		}),
		[FeedbackId.ProcessingOn]: createFeedback(ctx, {
			type: 'boolean',
			name: 'Processing On',
			description: 'React to a process on a strip being switched on, such as its gate, EQ or 48V phantom power',
			options: [
				GetDropdown('Selection', 'sel', [...allChannels]),
				GetDropdown(
					'Process',
					'process',
					Object.entries(PROCESSES).map(([id, { label }]) => getIdLabelPair(id, label)),
					'eq',
				),
			],
			defaultStyle: { bgcolor: combineRgb(0, 255, 0), color: combineRgb(0, 0, 0) },
			paths: (event) => {
				const resolved = getProcessCommand(event)
				return 'cmd' in resolved ? [resolved.cmd] : []
			},
			callback: (event) => {
				const resolved = getProcessCommand(event)
				if ('warning' in resolved) {
					if (loggedProcessWarnings.get(event.id) !== resolved.warning) self.logger?.warn(resolved.warning)
					loggedProcessWarnings.set(event.id, resolved.warning)
					return false
				}
				loggedProcessWarnings.delete(event.id)
				return (StateUtil.getNumberFromState(resolved.cmd, state) ?? 0) > 0
			},
		}),
	}
}
