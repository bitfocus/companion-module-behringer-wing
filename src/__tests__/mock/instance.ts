import { vi, type Mock } from 'vitest'
import type { CompanionActionEvent, CompanionFeedbackInfo, CompanionOptionValues } from '@companion-module/base'
import { WingState, WingSubscriptions } from '../../state/index.js'
import { WingTransitions } from '../../handlers/transitions.js'
import { FeedbackId } from '../../feedbacks/utils.js'
import { TapTempo } from '../../handlers/tap-tempo.js'
import { ConnectionStatus } from '../../handlers/connection-status.js'
import { getDeskModel } from '../../models/index.js'
import type { ModelSpec, WingModel } from '../../models/types.js'
import type { DeskContext } from '../../desk-context.js'
import type { ActionHooks } from '../../actions/index.js'
import type { FeedbackHooks } from '../../feedbacks/index.js'
import type { FakeLogger } from '../../handlers/__tests__/helpers.js'

/**
 * A stand-in for the module instance with only the parts actions, feedbacks and presets use.
 * State and subscriptions are real, so tests can seed desk values and inspect subscriptions.
 * Everything sent to the desk is recorded in `sent` instead of going over the network.
 */
export interface SentCommand {
	path: string
	value: number | string | undefined
}

export interface FakeInstance {
	desk: DeskContext
	actionHooks: ActionHooks
	feedbackHooks: FeedbackHooks
	tapTempo: TapTempo
	checkFeedbacks: Mock<(...ids: string[]) => void>
	checkFeedbacksById: Mock<(...ids: string[]) => void>
	model: ModelSpec
	state: WingState
	subscriptions: WingSubscriptions
	/** Starts as for a fresh connection to a console of the fake's model */
	connectionStatus: ConnectionStatus
	/** Every command sent to the desk, in order; `sendCommand.mock.calls` also has the prefer-float flag */
	sent: SentCommand[]
	sendCommand: Mock<(path: string, value?: number | string, preferFloat?: boolean) => Promise<void>>
	ensureLoaded: Mock<(path: string, arg?: string | number) => void>
	/** Resolves true, as if the console answered without changing the state; tests seed the reply themselves */
	getAndWait: Mock<(path: string) => Promise<boolean>>
	/** Resolves undefined, as if the console did not answer */
	get: Mock<(path: string) => Promise<string | undefined>>
	logger: FakeLogger
	/** Seed a desk value, as if the console had reported it */
	setDesk: (path: string, value: number | string) => void
}

export function createFakeInstance(modelId?: WingModel): FakeInstance {
	const model = getDeskModel(modelId)
	const state = new WingState(model)
	const subscriptions = new WingSubscriptions()
	const sent: SentCommand[] = []

	const sendCommand = vi.fn(async (path: string, value?: number | string, _preferFloat?: boolean): Promise<void> => {
		sent.push({ path, value })
	})
	const ensureLoaded = vi.fn<(path: string, arg?: string | number) => void>()
	const getAndWait = vi.fn<(path: string) => Promise<boolean>>(async () => true)
	const get = vi.fn<(path: string) => Promise<string | undefined>>(async () => undefined)
	const logger: FakeLogger = { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }

	const checkFeedbacks = vi.fn<(...ids: string[]) => void>()
	const checkFeedbacksById = vi.fn<(...ids: string[]) => void>()
	const transitions = new WingTransitions({ send: sendCommand, logger }, () => checkFeedbacks(FeedbackId.FadeRunning))
	const desk: DeskContext = {
		model,
		logger,
		state,
		subscriptions,
		transitions,
		send: sendCommand,
		get,
		getAndWait,
		ensureLoaded,
	}
	const tapTempo = new TapTempo((ids) => checkFeedbacksById(...ids))
	const connectionStatus = new ConnectionStatus(() => checkFeedbacks(FeedbackId.ConnectionState))
	connectionStatus.reset(model.id)
	const actionHooks: ActionHooks = {
		tapTempo,
		onStoredChange: () => checkFeedbacks(FeedbackId.ChangedSinceStored),
	}
	const feedbackHooks: FeedbackHooks = { tapTempo, connectionStatus }

	function setDesk(path: string, value: number | string): void {
		state.set(path, [typeof value === 'number' ? { type: 'f', value } : { type: 's', value }])
	}

	return {
		desk,
		actionHooks,
		feedbackHooks,
		tapTempo,
		checkFeedbacks,
		checkFeedbacksById,
		model,
		state,
		subscriptions,
		connectionStatus,
		sent,
		sendCommand,
		ensureLoaded,
		getAndWait,
		get,
		logger,
		setDesk,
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
