import type { ModelSpec } from './models/types.js'
import type { WingState, FeedbackPaths } from './state/index.js'
import type { WingTransitions } from './handlers/transitions.js'
import type { ConsoleSession, ConsoleWire } from './handlers/console-session.js'
import type { StateHandler } from './handlers/state-handler.js'
import type { TapTempo } from './handlers/tap-tempo.js'
import type { ConnectionStatus } from './handlers/connection-status.js'
import type { FeedbackId } from './feedbacks/utils.js'
import type { DeskMeters } from './meters/watchers.js'
import type { ClipHolds } from './meters/clip-holds.js'
import type { CopiedLeaf } from './native/native-port.js'

export type NodeData = string | readonly CopiedLeaf[]

export interface DeskContext {
	readonly model: ModelSpec
	/** Read on every access: clearing the state replaces it, so holding on to it would go stale */
	readonly state: WingState
	readonly feedbackPaths: FeedbackPaths
	readonly transitions: WingTransitions
	readonly osc: DeskOsc
	readonly tapTempo: TapTempo
	readonly connectionStatus: ConnectionStatus
	readonly meters: DeskMeters
	readonly clipHolds: Pick<ClipHolds, 'update' | 'clear'>
	readonly recheck: (...feedbackTypes: FeedbackId[]) => void
	/** Takes the ids of feedback instances, not feedback types. */
	readonly recheckById: (...feedbackIds: string[]) => void
}

export interface DeskOsc {
	/** Over OSC followed by a get, so the state learns the value the console took. */
	set(path: string, value: number | string, opts?: { float?: boolean }): void
	/**
	 * In native mode answers from the Console Mirror once the replies to the requests already sent are in.
	 * @returns false when the console did not answer in time or the state was cleared meanwhile; never rejects
	 */
	read(path: string): Promise<boolean>
	/** @returns the node data, or undefined when the console did not answer in time */
	readNode(path: string): Promise<NodeData | undefined>
	/** Native mode only: OSC sets node data with `set`. */
	pasteNode(path: string, leaves: readonly CopiedLeaf[]): void
	list(path: string): void
}

interface ConnectionSource {
	readonly session?: ConsoleSession | undefined
	readonly stateHandler?: StateHandler | undefined
}

interface DeskSource extends ConnectionSource {
	readonly model: ModelSpec
	readonly transitions: WingTransitions
	readonly tapTempo: TapTempo
	readonly connectionStatus: ConnectionStatus
	readonly meterWatchers: DeskMeters
	readonly clipHolds: Pick<ClipHolds, 'update' | 'clear'>
	checkFeedbacks(feedbackType: FeedbackId, ...feedbackTypes: FeedbackId[]): void
	checkFeedbacksById(...feedbackIds: string[]): void
}

/** Looks up the session and state handler on every call, so neither holds the other and a reconnect leaves no stale one. */
export function createDeskOsc(source: ConnectionSource): DeskOsc {
	const native = (): boolean => source.session?.native === true
	return {
		set: (path, value, opts) => source.session?.set(path, value, opts),
		read: async (path) => {
			if (!native()) return (await source.stateHandler?.read(path)) ?? false
			await source.session?.whenAnswered()
			return source.session?.mirrored(path) !== undefined
		},
		readNode: async (path) => (native() ? source.session?.copyNode(path) : source.stateHandler?.readNode(path)),
		pasteNode: (path, leaves) => source.session?.pasteNode(path, leaves),
		list: (path) => source.stateHandler?.list(path),
	}
}

export function createConsoleWire(source: Pick<ConnectionSource, 'session'>): ConsoleWire {
	return {
		get: (path, opts) => source.session?.get(path, opts),
		get reportsPlainChanges() {
			return source.session?.reportsPlainChanges
		},
	}
}

/** Throws on `state` or `feedbackPaths` before the instance has started its handlers. */
export function createDeskContext(source: DeskSource): DeskContext {
	return {
		get model() {
			return source.model
		},
		get state() {
			const state = source.stateHandler?.state
			if (!state) throw new Error('The desk state is not available before the module starts')
			return state
		},
		get feedbackPaths() {
			const feedbackPaths = source.session?.feedbackPaths
			if (!feedbackPaths) throw new Error('The feedback paths are not available before the module starts')
			return feedbackPaths
		},
		get transitions() {
			return source.transitions
		},
		get tapTempo() {
			return source.tapTempo
		},
		get connectionStatus() {
			return source.connectionStatus
		},
		get meters() {
			return source.meterWatchers
		},
		get clipHolds() {
			return source.clipHolds
		},
		osc: createDeskOsc(source),
		// Companion rechecks every feedback when called without ids
		recheck: (...feedbackTypes) => {
			const [first, ...rest] = feedbackTypes
			if (first !== undefined) source.checkFeedbacks(first, ...rest)
		},
		recheckById: (...feedbackIds) => {
			if (feedbackIds.length > 0) source.checkFeedbacksById(...feedbackIds)
		},
	}
}
