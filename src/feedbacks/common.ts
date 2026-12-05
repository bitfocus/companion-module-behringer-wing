import type { CompanionFeedbackDefinitions, CompanionFeedbackInfo } from '@companion-module/base'
import { combineRgb } from '@companion-module/base'
import type { InstanceBaseExt } from '../types.js'
import type { WingConfig } from '../config.js'
import {
	GetCheckbox,
	GetDropdown,
	GetMuteDropdown,
	GetNumberField,
	GetSendSourceDestinationFields,
} from '../choices/common.js'
import { getIdLabelPair } from '../choices/utils.js'
import { getMonitorOptions } from '../choices/config.js'
import * as ActionUtil from '../actions/utils.js'
import { mainAssignSelPath, resolveSel, sendSelPath } from '../paths/index.js'
import { ConfigurationCommands } from '../commands/config.js'
import { StateUtil } from '../state/index.js'
import { createFeedback, FeedbackId, getFeedbackContext, stateMatchesNumberOption } from './utils.js'

// Matches the console's 0.1 dB display step, so a level shown as "-10.0" counts as equal to -10
const LEVEL_TOLERANCE_DB = 0.05
// The console reports a fully closed fader as -oo, and the state stores it as -140
const FADER_DOWN_DB = -140

function compareLevel(level: number, comparison: string, threshold: number): boolean {
	const down = level <= FADER_DOWN_DB
	const thresholdDown = threshold <= FADER_DOWN_DB
	const equal = down || thresholdDown ? down && thresholdDown : Math.abs(level - threshold) <= LEVEL_TOLERANCE_DB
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
		],
		'gt',
		'Equal allows a difference of up to 0.05 dB',
	),
	GetNumberField('Level (dB)', 'level', -144, 10, 0.1, 0, true, '-144 dB means the fader is fully down'),
]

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
	const loggedMainAssignWarnings = new Map<string, string>()

	const mainAssignSources = [...state.namedChoices.channels, ...state.namedChoices.auxes, ...state.namedChoices.busses]

	const faderLevelChoices = [
		...allChannelsAndDcas,
		...state.namedChoices.matrices.map((m) => getIdLabelPair(`${m.id}/dir`, `${m.label} Direct Input`)),
		...getMonitorOptions().map((m) => getIdLabelPair(`/cfg/mon/${m.id}`, m.label)),
	]

	const stateMatchesLevelOptions = (event: CompanionFeedbackInfo, cmd: string | undefined): boolean => {
		if (!cmd) return false
		const level = StateUtil.getNumberFromState(cmd, state)
		if (level === undefined) return false
		const threshold = ActionUtil.getNumberWithVariables(event, 'level', NaN)
		if (isNaN(threshold)) return false
		return compareLevel(level, ActionUtil.getStringWithVariables(event, 'comparison'), threshold)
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
				const { src, dest } = ActionUtil.GetSendSourceDestinationFieldsWithVariables(event)
				const warning = ActionUtil.getInvalidSendWarning(src, dest)
				if (warning) {
					if (loggedSendWarnings.get(event.id) !== warning) self.logger?.warn(warning)
					loggedSendWarnings.set(event.id, warning)
					return false
				}
				loggedSendWarnings.delete(event.id)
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
			description: 'React to a strip, matrix direct input or monitor level compared to a level in dB',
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
			description: "React to a send's level compared to a level in dB",
			options: [...GetSendSourceDestinationFields(allSendSources, sendDestinations), ...levelComparisonOptions],
			defaultStyle: { bgcolor: combineRgb(0, 255, 0), color: combineRgb(0, 0, 0) },
			paths: (event) => {
				const { src, dest } = ActionUtil.GetSendSourceDestinationFieldsWithVariables(event)
				if (ActionUtil.getInvalidSendWarning(src, dest)) return []
				const cmd = sendSelPath(src, dest, 'lvl')
				return cmd ? [cmd] : []
			},
			callback: (event, [cmd]) => {
				const { src, dest } = ActionUtil.GetSendSourceDestinationFieldsWithVariables(event)
				const warning = ActionUtil.getInvalidSendWarning(src, dest)
				if (warning) {
					if (loggedSendWarnings.get(event.id) !== warning) self.logger?.warn(warning)
					loggedSendWarnings.set(event.id, warning)
					return false
				}
				loggedSendWarnings.delete(event.id)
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
	}
}
