import type { ModelSpec } from './models/types.js'
import type { WingState, FeedbackPaths } from './state/index.js'
import type { WingTransitions } from './handlers/transitions.js'
import type { ConsoleSession, ConsoleWire } from './handlers/console-session.js'
import type { StateHandler } from './handlers/state-handler.js'

export interface DeskContext {
	readonly model: ModelSpec
	/** Read on every access: clearing the state replaces it, so holding on to it would go stale */
	readonly state: WingState
	readonly feedbackPaths: FeedbackPaths
	readonly transitions: WingTransitions
	readonly osc: DeskOsc
}

export interface DeskOsc {
	/** Followed by a get, so the state learns the value the console took. */
	set(path: string, value: number | string, opts?: { float?: boolean }): void
	/** @returns false when the console did not answer in time or the state was cleared meanwhile; never rejects */
	read(path: string): Promise<boolean>
	/** @returns the node data, or undefined when the console did not answer in time */
	readNode(path: string): Promise<string | undefined>
	list(path: string): void
}

interface ConnectionSource {
	readonly session?: ConsoleSession | undefined
	readonly stateHandler?: StateHandler | undefined
}

interface DeskSource extends ConnectionSource {
	readonly model: ModelSpec
	readonly transitions: WingTransitions
}

/** Looks up the session and state handler on every call, so neither holds the other and a reconnect leaves no stale one. */
export function createDeskOsc(source: ConnectionSource): DeskOsc {
	return {
		set: (path, value, opts) => source.session?.set(path, value, opts),
		read: async (path) => (await source.stateHandler?.read(path)) ?? false,
		readNode: async (path) => source.stateHandler?.readNode(path),
		list: (path) => source.stateHandler?.list(path),
	}
}

export function createConsoleWire(source: Pick<ConnectionSource, 'session'>): ConsoleWire {
	return { get: (path, opts) => source.session?.get(path, opts) }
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
		osc: createDeskOsc(source),
	}
}
