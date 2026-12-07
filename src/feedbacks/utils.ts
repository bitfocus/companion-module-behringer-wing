import type {
	CompanionBooleanFeedbackDefinition,
	CompanionFeedbackDefinitionBase,
	CompanionFeedbackInfo,
	CompanionOptionValues,
	CompanionValueFeedbackDefinition,
	JsonValue,
	StringKeys,
} from '@companion-module/base'
import type { InstanceBaseExt } from '../types.js'
import type { WingConfig } from '../config.js'
import type { WingState, WingSubscriptions } from '../state/index.js'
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
}

export interface FeedbackContext {
	state: WingState
	subs: WingSubscriptions
	ensureLoaded: (path: string) => void
	warn: (message: string) => void
	loggedWarnings: Map<string, string>
}

// Definitions are rebuilt on every state update, so the warn-once memory is kept per subscription registry
const loggedWarningsBySubs = new WeakMap<WingSubscriptions, Map<string, string>>()

export function getFeedbackContext(self: InstanceBaseExt<WingConfig>): FeedbackContext {
	const state = self.stateHandler?.state
	if (!state) throw new Error('State handler or state is not available')
	const subs = self.feedbackHandler?.subscriptions
	if (!subs) throw new Error('Feedback handler or subscriptions are not available')
	const stateHandler = self.stateHandler
	if (!stateHandler) throw new Error('State handler or ensureLoaded is not available')
	let loggedWarnings = loggedWarningsBySubs.get(subs)
	if (!loggedWarnings) {
		loggedWarnings = new Map()
		loggedWarningsBySubs.set(subs, loggedWarnings)
	}
	return {
		state,
		subs,
		ensureLoaded: (path) => stateHandler.ensureLoaded(path),
		warn: (message) => self.logger?.warn(message),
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

const resolvedPaths = <T>(resolved: Resolved<T>): string[] => ('paths' in resolved ? resolved.paths : [])

/**
 * API v2 feedbacks have no subscribe hook, so subscriptions are set up in the callback:
 * paths only used by `previousOptions` are dropped, and the current paths are (re-)registered.
 * Registering is idempotent, and only paths new to this feedback instance are requested from the desk.
 * Re-registering on every run also restores subscriptions after the feedback handler is recreated.
 */
function withSubscriptions<O extends CompanionOptionValues, T, R>(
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
					if (!current.has(path)) ctx.subs.unsubscribe(path, event.id)
				}
			}
			for (const path of current) {
				if (ctx.subs.subscribe(path, event.id, event.feedbackId as FeedbackId)) ctx.ensureLoaded(path)
			}
			if ('warning' in resolved) {
				if (ctx.loggedWarnings.get(event.id) !== resolved.warning) ctx.warn(resolved.warning)
				ctx.loggedWarnings.set(event.id, resolved.warning)
				return unresolved
			}
			ctx.loggedWarnings.delete(event.id)
			return callback(event, resolved.target)
		},
		unsubscribe: (event) => {
			ctx.loggedWarnings.delete(event.id)
			for (const path of resolvedPaths(resolve(event))) {
				ctx.subs.unsubscribe(path, event.id)
			}
		},
	}
}

/** Create a boolean feedback that keeps its path subscriptions in sync with its options. */
export function createFeedback<O extends CompanionOptionValues, T>(
	ctx: FeedbackContext,
	{ resolve, callback, ...rest }: WingFeedbackDefinition<NoInfer<O>, T>,
): CompanionBooleanFeedbackDefinition<O> {
	return { ...rest, ...withSubscriptions(ctx, { resolve, callback }, false) }
}

/** Create a value feedback that keeps its path subscriptions in sync with its options. */
export function createValueFeedback<O extends CompanionOptionValues, T>(
	ctx: FeedbackContext,
	{ resolve, callback, ...rest }: WingValueFeedbackDefinition<NoInfer<O>, T>,
): CompanionValueFeedbackDefinition<O> {
	return { ...rest, ...withSubscriptions(ctx, { resolve, callback }, null) }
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
