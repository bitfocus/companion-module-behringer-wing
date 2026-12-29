import type { CompanionFeedbackDefinitions, CompanionFeedbackInfo } from '@companion-module/base'
import { combineRgb } from '@companion-module/base'
import type { FeedbackSchema } from '../types.js'
import type { DeskContext } from '../desk-context.js'
import {
	GetCheckbox,
	GetDropdown,
	GetMuteDropdown,
	GetNumberField,
	GetSendPanLinkDropdown,
	GetSendTapDropdown,
} from '../choices/common.js'
import { getIdLabelPair } from '../choices/utils.js'
import { getMonitorOptions } from '../choices/config.js'
import * as ActionUtil from '../actions/utils.js'
import type { WithOptions } from '../actions/utils.js'
import { mainAssignSelPath, resolveSel, type SendLeaf, type StripParam } from '../paths/index.js'
import { resolveSend, type SendOptions, type SendTapPart } from '../sends/send.js'
import { getSendFields } from '../sends/fields.js'
import { ConfigurationCommands } from '../commands/config.js'
import { StateUtil } from '../state/index.js'
import {
	atPath,
	createFeedback,
	FeedbackId,
	getFeedbackContext,
	stateMatchesNumberOption,
	type Resolved,
} from './utils.js'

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

function resolveProcess(event: WithOptions<Partial<ProcessingOn>>): Resolved<string> {
	const id = ActionUtil.getStringWithVariables(event, 'process')
	const sel = ActionUtil.getStringWithVariables(event, 'sel')
	const process = Object.hasOwn(PROCESSES, id) ? PROCESSES[id as keyof typeof PROCESSES] : undefined
	if (!process) return { warning: `Processing On: unknown process "${id}"` }
	const cmd = resolveSel(sel, process.param)
	return cmd ? atPath(cmd) : { warning: `Processing On: "${sel}" has no ${process.label}` }
}

/** Level path for a Fader Level selection: a strip, a matrix direct input or a monitor. */
function getFaderLevelCommand(sel: string): string | undefined {
	if (sel.endsWith('/dir')) return resolveSel(sel.slice(0, -'/dir'.length), 'directInputLevel')
	const monitor = /^\/cfg\/mon\/(\d+)$/.exec(sel)
	if (monitor) return ConfigurationCommands.MonitorReadLevel(Number(monitor[1]))
	return resolveSel(sel, 'fader')
}

type Sel = { sel: string }
type LevelComparison = { comparison: string; level: number }
type MainAssign = Sel & { main: string }
type ProcessingOn = Sel & { process: string }

export type CommonFeedbackSchemas = {
	[FeedbackId.Mute]: FeedbackSchema<'boolean', Sel & { mute: string; include_dca_mgrp: boolean }>
	[FeedbackId.SendMute]: FeedbackSchema<'boolean', SendOptions & { mute: string }>
	[FeedbackId.FaderLevel]: FeedbackSchema<'boolean', Sel & LevelComparison>
	[FeedbackId.SendLevel]: FeedbackSchema<'boolean', SendOptions & LevelComparison>
	[FeedbackId.FadeRunning]: FeedbackSchema<'boolean', Sel & SendOptions & { target: string }>
	[FeedbackId.SendTap]: FeedbackSchema<'boolean', SendOptions & { tap: string }>
	[FeedbackId.SendPanLink]: FeedbackSchema<'boolean', SendOptions & { link: string }>
	[FeedbackId.SendPreAlwaysOn]: FeedbackSchema<'boolean', SendOptions & { pon: string }>
	[FeedbackId.Solo]: FeedbackSchema<'boolean', Sel & { solo: string }>
	[FeedbackId.InsertOn]: FeedbackSchema<'boolean', Sel & { insert: string; on: string }>
	[FeedbackId.MainAssign]: FeedbackSchema<'boolean', MainAssign>
	[FeedbackId.StripAudible]: FeedbackSchema<'boolean', MainAssign & { invert: boolean }>
	[FeedbackId.ProcessingOn]: FeedbackSchema<'boolean', ProcessingOn>
}

export function createCommonFeedbacks(desk: DeskContext): CompanionFeedbackDefinitions<CommonFeedbackSchemas> {
	const ctx = getFeedbackContext(desk)

	const allChannels = [
		...ctx.state.namedChoices.channels,
		...ctx.state.namedChoices.auxes,
		...ctx.state.namedChoices.busses,
		...ctx.state.namedChoices.matrices,
		...ctx.state.namedChoices.mains,
	]

	const allChannelsAndDcas = [...allChannels, ...ctx.state.namedChoices.dcas]

	const sendFields = getSendFields(ctx.state.namedChoices)

	const resolveEventSend = (event: WithOptions<Partial<SendOptions>>, part: SendLeaf | SendTapPart) =>
		resolveSend(ActionUtil.getStringWithVariables(event, 'src'), ActionUtil.getStringWithVariables(event, 'dest'), part)

	const sendFeedback = <O extends Partial<SendOptions>>(
		part: (event: CompanionFeedbackInfo<O>) => SendLeaf | SendTapPart,
		matches: (event: CompanionFeedbackInfo<O>, send: { path: string; value?: string | number }) => boolean,
	) => ({
		resolve: (event: CompanionFeedbackInfo<O>): Resolved<{ path: string; value?: string | number }> => {
			const send = resolveEventSend(event, part(event))
			return 'warning' in send ? send : { paths: [send.path], target: send }
		},
		callback: matches,
	})

	const resolveMainAssign = (
		name: string,
		event: WithOptions<Partial<MainAssign>>,
	): { sel: string; assign: string } | { warning: string } => {
		const sel = ActionUtil.getStringWithVariables(event, 'sel')
		const main = ActionUtil.getStringWithVariables(event, 'main')
		const assign = mainAssignSelPath(sel, main)
		return assign
			? { sel, assign }
			: { warning: `${name} ${sel} → ${main} skipped: only channels, auxes and buses can be assigned to mains 1 to 4` }
	}

	const resolveFaderLevel = (name: string, event: WithOptions<Partial<Sel>>): Resolved<string> => {
		const sel = ActionUtil.getStringWithVariables(event, 'sel')
		const cmd = getFaderLevelCommand(sel)
		return cmd ? atPath(cmd) : { warning: `${name}: "${sel}" has no level` }
	}

	const mainAssignSources = [
		...ctx.state.namedChoices.channels,
		...ctx.state.namedChoices.auxes,
		...ctx.state.namedChoices.busses,
	]

	const faderLevelChoices = [
		...allChannelsAndDcas,
		...ctx.state.namedChoices.matrices.map((m) => getIdLabelPair(`${m.id}/dir`, `${m.label} Direct Input`)),
		...getMonitorOptions().map((m) => getIdLabelPair(`/cfg/mon/${m.id}`, m.label)),
	]

	const stateMatchesLevelOptions = (event: WithOptions<Partial<LevelComparison>>, cmd: string): boolean => {
		const level = StateUtil.getNumberFromState(cmd, ctx.state)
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
				GetDropdown('Selection', 'sel', [...allChannelsAndDcas, ...ctx.state.namedChoices.mutegroups]),
				GetMuteDropdown('mute', 'State', false),
				GetCheckbox(
					'Include DCA and mute group mutes',
					'include_dca_mgrp',
					false,
					'Also count the strip as muted while a DCA or mute group mutes it. Has no effect on DCAs and mute groups.',
				),
			],
			defaultStyle: { bgcolor: combineRgb(0, 255, 0), color: combineRgb(0, 0, 0) },
			resolve: (event) => {
				const sel = ActionUtil.getStringWithVariables(event, 'sel')
				const effective = event.options.include_dca_mgrp ? resolveSel(sel, 'effectiveMute') : undefined
				const cmd = effective ?? resolveSel(sel, 'mute')
				return cmd ? atPath(cmd) : { warning: `Mute: "${sel}" has no mute` }
			},
			callback: (event, cmd) => {
				if (!cmd.endsWith('/$mute')) return stateMatchesNumberOption(ctx.state, event, cmd, 'mute')
				const muted = StateUtil.getNumberFromState(cmd, ctx.state)
				if (muted === undefined) return false
				return (muted > 0 ? 1 : 0) === ActionUtil.getNumberWithVariables(event, 'mute')
			},
		}),
		[FeedbackId.SendMute]: createFeedback(ctx, {
			type: 'boolean',
			name: 'Send Mute',
			description: "React to a change in a channel's send mute state",
			options: [...sendFields.single, GetMuteDropdown('mute', 'Mute', false)],
			defaultStyle: { bgcolor: combineRgb(0, 255, 0), color: combineRgb(0, 0, 0) },
			...sendFeedback(
				() => 'on',
				(event, { path }) => {
					let val = ActionUtil.getNumberWithVariables(event, 'mute')
					// Mute states are inverted for sends
					if (val != -1) {
						val = val == 0 ? 1 : 0
					}
					const currentValue = StateUtil.getNumberFromState(path, ctx.state)
					return typeof currentValue === 'number' && currentValue == val
				},
			),
		}),
		[FeedbackId.FaderLevel]: createFeedback(ctx, {
			type: 'boolean',
			name: 'Fader Level',
			description: 'React to a strip, matrix direct input or monitor level compared to a level',
			options: [GetDropdown('Selection', 'sel', faderLevelChoices), ...levelComparisonOptions],
			defaultStyle: { bgcolor: combineRgb(0, 255, 0), color: combineRgb(0, 0, 0) },
			resolve: (event) => resolveFaderLevel('Fader Level', event),
			callback: (event, cmd) => stateMatchesLevelOptions(event, cmd),
		}),
		[FeedbackId.SendLevel]: createFeedback(ctx, {
			type: 'boolean',
			name: 'Send Level',
			description: "React to a send's level compared to a level",
			options: [...sendFields.single, ...levelComparisonOptions],
			defaultStyle: { bgcolor: combineRgb(0, 255, 0), color: combineRgb(0, 0, 0) },
			...sendFeedback(
				() => 'lvl',
				(event, { path }) => stateMatchesLevelOptions(event, path),
			),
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
				...sendFields.single.map((field) => ({
					...field,
					isVisibleExpression: `$(options:target) == 'send'`,
				})),
			],
			defaultStyle: { bgcolor: combineRgb(255, 255, 0), color: combineRgb(0, 0, 0) },
			// Fades are tracked by the module, not reported by the desk
			resolve: (event): Resolved<string | undefined> => {
				const target = ActionUtil.getStringWithVariables(event, 'target')
				if (target === 'any') return { paths: [], target: undefined }
				if (target === 'send') {
					const send = resolveEventSend(event, 'lvl')
					return 'warning' in send ? send : { paths: [], target: send.path }
				}
				const fader = resolveFaderLevel('Fade Running', event)
				if ('warning' in fader) return fader
				// The level is read on another path than the one a fade sets
				const monitor = /^\/cfg\/mon\/(\d+)$/.exec(ActionUtil.getStringWithVariables(event, 'sel'))
				return { paths: [], target: monitor ? ConfigurationCommands.MonitorLevel(Number(monitor[1])) : fader.target }
			},
			callback: (_event, path) => desk.transitions.isRunning(path),
		}),
		[FeedbackId.SendTap]: createFeedback(ctx, {
			type: 'boolean',
			name: 'Send Tap',
			description: 'React to the point a send taps its signal from',
			options: [...sendFields.single, GetSendTapDropdown()],
			defaultStyle: { bgcolor: combineRgb(0, 255, 0), color: combineRgb(0, 0, 0) },
			...sendFeedback(
				(event) => ({ tap: ActionUtil.getStringWithVariables(event, 'tap') }),
				(_event, { path, value }) =>
					typeof value === 'string'
						? StateUtil.getStringFromState(path, ctx.state) === value
						: StateUtil.getNumberFromState(path, ctx.state) === value,
			),
		}),
		[FeedbackId.SendPanLink]: createFeedback(ctx, {
			type: 'boolean',
			name: 'Send Pan Link',
			description: "React to a send's pan link",
			options: [...sendFields.panSingle, GetSendPanLinkDropdown('link')],
			defaultStyle: { bgcolor: combineRgb(0, 255, 0), color: combineRgb(0, 0, 0) },
			...sendFeedback<Partial<SendOptions & { link: string }>>(
				() => 'plink',
				(event, { path }) => stateMatchesNumberOption(ctx.state, event, path, 'link'),
			),
		}),
		[FeedbackId.SendPreAlwaysOn]: createFeedback(ctx, {
			type: 'boolean',
			name: 'Send Pre Always On',
			description: "React to a send's pre always on switch",
			options: [
				...sendFields.panSingle,
				GetDropdown('Pre Always On', 'pon', [getIdLabelPair('1', 'On'), getIdLabelPair('0', 'Off')]),
			],
			defaultStyle: { bgcolor: combineRgb(0, 255, 0), color: combineRgb(0, 0, 0) },
			...sendFeedback<Partial<SendOptions & { pon: string }>>(
				() => 'pon',
				(event, { path }) => stateMatchesNumberOption(ctx.state, event, path, 'pon'),
			),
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
			resolve: (event): Resolved<{ any: boolean; cmds: string[] }> => {
				const sel = ActionUtil.getStringWithVariables(event, 'sel')
				if (sel == 'any' || sel == 'all') {
					const cmds = allChannelsAndDcas.flatMap((s) => resolveSel(s.id as string, 'solo') ?? [])
					return { paths: cmds, target: { any: sel == 'any', cmds } }
				}
				const cmd = resolveSel(sel, 'solo')
				return cmd ? { paths: [cmd], target: { any: false, cmds: [cmd] } } : { warning: `Solo: "${sel}" has no solo` }
			},
			callback: (event, { any, cmds }) => {
				const solo = ActionUtil.getNumberWithVariables(event, 'solo')
				const isSolo = (cmd: string): boolean => StateUtil.getNumberFromState(cmd, ctx.state) == solo
				return any ? cmds.some(isSolo) : cmds.every(isSolo)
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
			resolve: (event): Resolved<{ pre?: string; post?: string }> => {
				const sel = ActionUtil.getStringWithVariables(event, 'sel')
				const pre = resolveSel(sel, 'preInsertOn')
				const post = resolveSel(sel, 'postInsertOn')
				const paths = [pre, post].filter((p) => p !== undefined)
				return paths.length > 0 ? { paths, target: { pre, post } } : { warning: `Insert On: "${sel}" has no insert` }
			},
			callback: (event, { pre, post }) => {
				const insert = ActionUtil.getStringWithVariables(event, 'insert')
				const on = ActionUtil.getNumberWithVariables(event, 'on')
				// Auxes have no post-insert, so a missing path reads as off
				const isOn = (cmd: string | undefined): boolean =>
					(cmd === undefined ? 0 : (StateUtil.getNumberFromState(cmd, ctx.state) ?? 0)) == on

				const preOn = isOn(pre)
				const postOn = isOn(post)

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
				GetDropdown('Main', 'main', ctx.state.namedChoices.mains),
			],
			defaultStyle: { bgcolor: combineRgb(0, 255, 0), color: combineRgb(0, 0, 0) },
			resolve: (event) => {
				const resolved = resolveMainAssign('Main Assign', event)
				return 'warning' in resolved ? resolved : atPath(resolved.assign)
			},
			callback: (_event, cmd) => StateUtil.getNumberFromState(cmd, ctx.state) === 1,
		}),
		[FeedbackId.StripAudible]: createFeedback(ctx, {
			type: 'boolean',
			name: 'Strip Audible',
			description:
				'React to whether a channel, aux or bus can be heard on a main: unmuted (also by DCAs and mute groups), fader above -oo and assigned to the main',
			options: [
				GetDropdown('Selection', 'sel', mainAssignSources),
				GetDropdown('Main', 'main', ctx.state.namedChoices.mains),
				GetCheckbox(
					'Invert',
					'invert',
					false,
					"Be true while the strip is not audible. Unlike Companion's own Invert, this stays false while the strip's state is still unknown.",
				),
			],
			defaultStyle: { bgcolor: combineRgb(0, 255, 0), color: combineRgb(0, 0, 0) },
			resolve: (event): Resolved<{ mute: string; fader: string; assign: string }> => {
				const resolved = resolveMainAssign('Strip Audible', event)
				if ('warning' in resolved) return resolved
				const { sel, assign } = resolved
				// $mute and $fdr already include DCA and mute group effects, so membership needs no tracking here
				const mute = resolveSel(sel, 'effectiveMute')
				const fader = resolveSel(sel, 'effectiveFader')
				if (!mute || !fader) return { warning: `Strip Audible: "${sel}" has no mute or fader` }
				return { paths: [mute, fader, assign], target: { mute, fader, assign } }
			},
			callback: (event, { mute, fader, assign }) => {
				const muted = StateUtil.getNumberFromState(mute, ctx.state)
				const level = StateUtil.getNumberFromState(fader, ctx.state)
				const assigned = StateUtil.getNumberFromState(assign, ctx.state)
				if (muted === undefined || level === undefined || assigned === undefined) return false
				const audible = muted === 0 && level > FADER_DOWN_DB && assigned === 1
				return event.options.invert ? !audible : audible
			},
		}),
		[FeedbackId.ProcessingOn]: createFeedback(ctx, {
			type: 'boolean',
			name: 'Processing On',
			description: 'React to a process on a strip being switched on',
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
			resolve: resolveProcess,
			callback: (_event, cmd) => (StateUtil.getNumberFromState(cmd, ctx.state) ?? 0) > 0,
		}),
	}
}
