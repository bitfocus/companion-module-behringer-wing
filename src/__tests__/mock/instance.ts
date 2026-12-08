import { vi, type Mock } from 'vitest'
import type { CompanionActionEvent, CompanionFeedbackInfo, CompanionOptionValues } from '@companion-module/base'
import { WingState, FeedbackPaths } from '../../state/index.js'
import { WingTransitions } from '../../handlers/transitions.js'
import type { FeedbackId } from '../../feedbacks/utils.js'
import { TapTempo } from '../../handlers/tap-tempo.js'
import { ConnectionStatus } from '../../handlers/connection-status.js'
import { getDeskModel } from '../../models/index.js'
import type { ModelSpec, WingModel } from '../../models/types.js'
import type { DeskContext, DeskOsc } from '../../desk-context.js'
import { MeterWatchers } from '../../meters/watchers.js'
import { ClipHolds } from '../../meters/clip-holds.js'
import type { MeterStrip } from '../../meters/plan.js'

/**
 * A stand-in for the module instance with only the parts actions, feedbacks and presets use.
 * State and feedback paths are real, so tests can seed desk values and inspect the feedback paths.
 * Everything sent to the desk is recorded in `sent` instead of going over the network.
 */
export interface SentCommand {
	path: string
	value: number | string
}

export interface FakeOsc {
	set: Mock<DeskOsc['set']>
	/** Resolves true, as if the console answered without changing the state; tests seed the reply themselves */
	read: Mock<DeskOsc['read']>
	/** Resolves undefined, as if the console did not answer */
	readNode: Mock<DeskOsc['readNode']>
	pasteNode: Mock<DeskOsc['pasteNode']>
	list: Mock<DeskOsc['list']>
}

export interface FakeInstance {
	desk: DeskContext
	tapTempo: TapTempo
	checkFeedbacks: Mock<(...ids: string[]) => void>
	checkFeedbacksById: Mock<(...ids: string[]) => void>
	model: ModelSpec
	state: WingState
	feedbackPaths: FeedbackPaths
	/** Starts as for a fresh connection to a console of the fake's model */
	connectionStatus: ConnectionStatus
	/** Every value set on the desk, in order; `osc.set.mock.calls` also has the float option */
	sent: SentCommand[]
	osc: FakeOsc
	/** Seed a desk value, as if the console had reported it */
	setDesk: (path: string, value: number | string) => void
	clearState: () => void
	/** Seed a meter level in dB, as if the Meter Stream had reported it */
	setMeter: (variableId: string, db: number) => void
	/** Every union of strips the meter feedbacks asked for, in order */
	meterRequests: MeterStrip[][]
}

export function createFakeInstance(modelId?: WingModel): FakeInstance {
	const model = getDeskModel(modelId)
	let state = new WingState(model)
	const feedbackPaths = new FeedbackPaths()
	const sent: SentCommand[] = []

	const osc: FakeOsc = {
		set: vi.fn<DeskOsc['set']>((path, value) => {
			sent.push({ path, value })
		}),
		read: vi.fn<DeskOsc['read']>(async () => true),
		readNode: vi.fn<DeskOsc['readNode']>(async () => undefined),
		pasteNode: vi.fn<DeskOsc['pasteNode']>(),
		list: vi.fn<DeskOsc['list']>(),
	}

	const checkFeedbacks = vi.fn<(...ids: string[]) => void>()
	const checkFeedbacksById = vi.fn<(...ids: string[]) => void>()
	const recheck = {
		recheck: (...ids: FeedbackId[]) => {
			if (ids.length > 0) checkFeedbacks(...ids)
		},
		recheckById: (...ids: string[]) => {
			if (ids.length > 0) checkFeedbacksById(...ids)
		},
	}
	const transitions = new WingTransitions({ osc, ...recheck })
	const tapTempo = new TapTempo(recheck)
	const connectionStatus = new ConnectionStatus(recheck)
	connectionStatus.reset(model.id)
	const meterLevels = new Map<string, number>()
	const meterRequests: MeterStrip[][] = []
	const meters = new MeterWatchers({
		request: (strips) => meterRequests.push(strips),
		recheck: recheck.recheckById,
		level: (id) => meterLevels.get(id),
	})
	const desk: DeskContext = {
		model,
		get state() {
			return state
		},
		feedbackPaths,
		transitions,
		osc,
		tapTempo,
		connectionStatus,
		meters,
		clipHolds: new ClipHolds((id) => recheck.recheckById(id)),
		...recheck,
	}

	function setDesk(path: string, value: number | string): void {
		state.set(path, [typeof value === 'number' ? { type: 'f', value } : { type: 's', value }])
	}

	return {
		desk,
		tapTempo,
		checkFeedbacks,
		checkFeedbacksById,
		model,
		get state() {
			return state
		},
		feedbackPaths,
		connectionStatus,
		sent,
		osc,
		setDesk,
		clearState: () => {
			state = new WingState(model)
		},
		setMeter: (id, db) => meterLevels.set(id, db),
		meterRequests,
	}
}

/** Build an action event. Companion resolves expressions before the callback, so options are plain values. */
export function actionEvent(actionId: string, options: CompanionOptionValues): CompanionActionEvent {
	return { id: 'action-1', controlId: 'bank:1', actionId, options, surfaceId: undefined }
}

/** Build a feedback event, with `previousOptions` set when the options just changed */
export function feedbackEvent(
	feedbackId: string,
	options: CompanionOptionValues,
	previousOptions: CompanionOptionValues | null = null,
): CompanionFeedbackInfo {
	return { type: 'boolean', id: 'feedback-1', controlId: 'bank:1', feedbackId, options, previousOptions }
}

/** The callback context; under API v2 Companion resolves options itself, so the module must not call into it */
export const callbackContext = new Proxy(
	{},
	{
		get: (_target, prop) => {
			throw new Error(`Unexpected use of the callback context: ${String(prop)}`)
		},
	},
) as never
