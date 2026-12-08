import type {
	CompanionBooleanFeedbackDefinition,
	CompanionFeedbackDefinitionBase,
	CompanionFeedbackInfo,
	CompanionOptionValues,
	CompanionValueFeedbackDefinition,
	JsonValue,
	StringKeys,
} from '@companion-module/base'
import { createModuleLogger } from '@companion-module/base'
import type { DeskContext } from '../desk-context.js'
import type { WingState, FeedbackPaths } from '../state/index.js'
import { StateUtil } from '../state/index.js'
import * as ActionUtil from '../actions/utils.js'

export enum FeedbackId {
	Mute = 'mute',
	SendMute = 'send-mute',
	FaderLevel = 'fader-level',
	SendLevel = 'send-level',
	FadeRunning = 'fade-running',
	SendTap = 'send-tap',
	SendPanLink = 'send-pan-link',
	SendPreAlwaysOn = 'send-pre-always-on',
	AesStatus = 'aes-status',
	RecorderState = 'recorder-state',
	PlayerState = 'player-state',
	WLiveSDState = 'wlive-sd-state',
	WLivePlaybackState = 'wlive-playback-state',
	GpioState = 'gpio-state',
	Solo = 'solo',
	SoloDim = 'solo-dim',
	SoloMono = 'solo-mono',
	SoloLRSwap = 'solo-lr-swap',
	Talkback = 'talkback',
	TalkbackAssign = 'talkback-assign',
	InsertOn = 'insert-on',
	MainAssign = 'main-assign',
	StripAudible = 'strip-audible',
	ProcessingOn = 'processing-on',
	MainAltSwitch = 'main-alt-switch',
	ActiveScene = 'active-scene',
	SofActive = 'sof-active',
	StripSelected = 'strip-selected',
	FxTempo = 'fx-tempo',
	OscValueMatches = 'osc-value-matches',
	OscValue = 'osc-value',
	ChangedSinceStored = 'changed-since-stored',
	ConnectionState = 'connection-state',
	SignalPresent = 'signal-present',
	Clip = 'clip',
}

const logger = createModuleLogger('Feedbacks')

export interface FeedbackContext {
	readonly state: WingState
	feedbackPaths: FeedbackPaths
	read: (path: string) => void
	warn: (message: string) => void
	loggedWarnings: Map<string, string>
}

// Definitions are rebuilt on every state update, so the warn-once memory is kept per feedback path registry
const loggedWarningsByPaths = new WeakMap<FeedbackPaths, Map<string, string>>()

export function getFeedbackContext(desk: DeskContext): FeedbackContext {
	const feedbackPaths = desk.feedbackPaths
	let loggedWarnings = loggedWarningsByPaths.get(feedbackPaths)
	if (!loggedWarnings) {
		loggedWarnings = new Map()
		loggedWarningsByPaths.set(feedbackPaths, loggedWarnings)
	}
	return {
		get state() {
			return desk.state
		},
		feedbackPaths,
		read: (path) => {
			if (!desk.state.mirrored) void desk.osc.read(path)
		},
		warn: (message) => logger.warn(message),
		loggedWarnings,
	}
}

export type Resolved<T> = { paths: string[]; target: T } | { warning: string }

export const atPath = (path: string): Resolved<string> => ({ paths: [path], target: path })

type ResolverCallback<O extends CompanionOptionValues, T, R> = {
	/** A warning is logged once per feedback instance until it changes or the target resolves */
	resolve: (event: CompanionFeedbackInfo<O>) => Resolved<T>
	callback: (event: CompanionFeedbackInfo<O>, target: T) => R
}

type BooleanBase<O extends CompanionOptionValues> = Omit<
	CompanionBooleanFeedbackDefinition<O>,
	'callback' | 'unsubscribe'
>
type ValueBase<O extends CompanionOptionValues> = Omit<CompanionValueFeedbackDefinition<O>, 'callback' | 'unsubscribe'>

export type WingFeedbackDefinition<O extends CompanionOptionValues, T> = BooleanBase<O> &
	ResolverCallback<O, T, boolean>
export type WingValueFeedbackDefinition<O extends CompanionOptionValues, T> = ValueBase<O> &
	ResolverCallback<O, T, JsonValue>

/** Logs `warning` unless it is the one last logged for this feedback instance. */
export function warnOnce(ctx: FeedbackContext, feedbackId: string, warning: string): void {
	if (ctx.loggedWarnings.get(feedbackId) !== warning) ctx.warn(warning)
	ctx.loggedWarnings.set(feedbackId, warning)
}

/** Forgets the feedback instance's last warning, so the same warning logs again if it comes back. */
export function clearWarning(ctx: FeedbackContext, feedbackId: string): void {
	ctx.loggedWarnings.delete(feedbackId)
}

const resolvedPaths = <T>(resolved: Resolved<T>): string[] => ('paths' in resolved ? resolved.paths : [])

/**
 * API v2 feedbacks have no subscribe hook, so feedback paths are registered in the callback:
 * paths only used by `previousOptions` are dropped, and the current paths are (re-)registered.
 * Registering is idempotent, and only paths new to this feedback instance are requested from the desk.
 * Re-registering on every run also restores the feedback paths after the feedback handler is recreated.
 */
function withFeedbackPaths<O extends CompanionOptionValues, T, R>(
	ctx: FeedbackContext,
	{ resolve, callback }: ResolverCallback<O, T, R>,
	unresolved: R,
): Pick<CompanionFeedbackDefinitionBase<O>, 'unsubscribe'> & { callback: (event: CompanionFeedbackInfo<O>) => R } {
	return {
		callback: (event) => {
			const resolved = resolve(event)
			const current = new Set(resolvedPaths(resolved))
			if (event.previousOptions) {
				for (const path of resolvedPaths(resolve({ ...event, options: event.previousOptions }))) {
					if (!current.has(path)) ctx.feedbackPaths.remove(path, event.id)
				}
			}
			for (const path of current) {
				if (ctx.feedbackPaths.add(path, event.id, event.feedbackId as FeedbackId)) ctx.read(path)
			}
			if ('warning' in resolved) {
				warnOnce(ctx, event.id, resolved.warning)
				return unresolved
			}
			clearWarning(ctx, event.id)
			return callback(event, resolved.target)
		},
		unsubscribe: (event) => {
			clearWarning(ctx, event.id)
			for (const path of resolvedPaths(resolve(event))) {
				ctx.feedbackPaths.remove(path, event.id)
			}
		},
	}
}

/** Create a boolean feedback that keeps its feedback paths in sync with its options. */
export function createFeedback<O extends CompanionOptionValues, T>(
	ctx: FeedbackContext,
	{ resolve, callback, ...rest }: WingFeedbackDefinition<NoInfer<O>, T>,
): CompanionBooleanFeedbackDefinition<O> {
	return { ...rest, ...withFeedbackPaths(ctx, { resolve, callback }, false) }
}

/** Create a value feedback that keeps its feedback paths in sync with its options. */
export function createValueFeedback<O extends CompanionOptionValues, T>(
	ctx: FeedbackContext,
	{ resolve, callback, ...rest }: WingValueFeedbackDefinition<NoInfer<O>, T>,
): CompanionValueFeedbackDefinition<O> {
	return { ...rest, ...withFeedbackPaths(ctx, { resolve, callback }, null) }
}

/**
 * Check whether the numeric desk value at `cmd` equals the number selected in the given option.
 */
export function stateMatchesNumberOption<O extends CompanionOptionValues>(
	state: WingState,
	event: ActionUtil.WithOptions<O>,
	cmd: string,
	option: NoInfer<StringKeys<O>>,
): boolean {
	const val = ActionUtil.getNumberWithVariables(event, option)
	const currentValue = StateUtil.getNumberFromState(cmd, state)
	return typeof currentValue === 'number' && currentValue == val
}
