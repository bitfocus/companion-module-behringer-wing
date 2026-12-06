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
}

export function getFeedbackContext(self: InstanceBaseExt<WingConfig>): FeedbackContext {
	const state = self.stateHandler?.state
	if (!state) throw new Error('State handler or state is not available')
	const subs = self.feedbackHandler?.subscriptions
	if (!subs) throw new Error('Feedback handler or subscriptions are not available')
	const stateHandler = self.stateHandler
	if (!stateHandler) throw new Error('State handler or ensureLoaded is not available')
	return { state, subs, ensureLoaded: (path) => stateHandler.ensureLoaded(path) }
}

export type WingFeedbackDefinition<O extends CompanionOptionValues> = Omit<
	CompanionBooleanFeedbackDefinition<O>,
	'callback' | 'unsubscribe'
> & {
	/** The desk paths the feedback state depends on, for the given options */
	paths: (event: CompanionFeedbackInfo<O>) => string[]
	/** Called to get the feedback value, with the paths returned by `paths` for the current options */
	callback: (event: CompanionFeedbackInfo<O>, paths: string[]) => boolean
}

export type WingValueFeedbackDefinition<O extends CompanionOptionValues> = Omit<
	CompanionValueFeedbackDefinition<O>,
	'callback' | 'unsubscribe'
> & {
	/** The desk paths the feedback value depends on, for the given options */
	paths: (event: CompanionFeedbackInfo<O>) => string[]
	/** Called to get the feedback value, with the paths returned by `paths` for the current options */
	callback: (event: CompanionFeedbackInfo<O>, paths: string[]) => JsonValue
}

/**
 * Wrap a feedback callback so that it keeps the feedback's path subscriptions in sync with its options.
 *
 * API v2 feedbacks have no subscribe hook, so subscriptions are set up in the callback:
 * paths only used by `previousOptions` are dropped, and the current paths are (re-)registered.
 * Registering is idempotent, and only paths new to this feedback instance are requested from the desk.
 * Re-registering on every run also restores subscriptions after the feedback handler is recreated.
 */
function withSubscriptions<O extends CompanionOptionValues, T>(
	ctx: FeedbackContext,
	paths: (event: CompanionFeedbackInfo<O>) => string[],
	callback: (event: CompanionFeedbackInfo<O>, paths: string[]) => T,
): Pick<CompanionFeedbackDefinitionBase<O>, 'unsubscribe'> & { callback: (event: CompanionFeedbackInfo<O>) => T } {
	return {
		callback: (event) => {
			const currentPaths = paths(event)
			const current = new Set(currentPaths)
			if (event.previousOptions) {
				for (const path of paths({ ...event, options: event.previousOptions })) {
					if (!current.has(path)) ctx.subs.unsubscribe(path, event.id)
				}
			}
			for (const path of current) {
				if (ctx.subs.subscribe(path, event.id, event.feedbackId as FeedbackId)) ctx.ensureLoaded(path)
			}
			return callback(event, currentPaths)
		},
		unsubscribe: (event) => {
			for (const path of paths(event)) {
				ctx.subs.unsubscribe(path, event.id)
			}
		},
	}
}

/** Create a boolean feedback that keeps its path subscriptions in sync with its options. */
export function createFeedback<O extends CompanionOptionValues>(
	ctx: FeedbackContext,
	definition: WingFeedbackDefinition<NoInfer<O>>,
): CompanionBooleanFeedbackDefinition<O> {
	const { paths, callback, ...rest } = definition
	return { ...rest, ...withSubscriptions(ctx, paths, callback) }
}

/** Create a value feedback that keeps its path subscriptions in sync with its options. */
export function createValueFeedback<O extends CompanionOptionValues>(
	ctx: FeedbackContext,
	definition: WingValueFeedbackDefinition<NoInfer<O>>,
): CompanionValueFeedbackDefinition<O> {
	const { paths, callback, ...rest } = definition
	return { ...rest, ...withSubscriptions(ctx, paths, callback) }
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
