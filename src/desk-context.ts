import type { ModuleLogger } from '@companion-module/base'
import type { WingConfig } from './config.js'
import type { InstanceBaseExt } from './types.js'
import type { ModelSpec } from './models/types.js'
import type { WingState, WingSubscriptions } from './state/index.js'
import type { WingTransitions } from './handlers/transitions.js'

export interface DeskContext {
	readonly model: ModelSpec
	readonly logger: ModuleLogger | undefined
	/** Read on every access: clearing the state replaces it, so holding on to it would go stale */
	readonly state: WingState
	readonly subscriptions: WingSubscriptions
	readonly transitions: WingTransitions
	readonly send: (path: string, value?: number | string, preferFloat?: boolean) => Promise<void>
	/** @returns the node data, or undefined when the console did not answer in time */
	readonly get: (path: string) => Promise<string | undefined>
	/** @returns false when the console did not answer in time or the state was cleared meanwhile */
	readonly getAndWait: (path: string) => Promise<boolean>
	readonly ensureLoaded: (path: string, arg?: string | number) => void
}

type DeskSource = Pick<
	InstanceBaseExt<WingConfig>,
	'model' | 'logger' | 'transitions' | 'connection' | 'stateHandler' | 'feedbackHandler'
>

/** Throws on `state` or `subscriptions` before the instance has started its handlers. */
export function createDeskContext(source: DeskSource): DeskContext {
	return {
		get model() {
			return source.model
		},
		get logger() {
			return source.logger
		},
		get state() {
			const state = source.stateHandler?.state
			if (!state) throw new Error('The desk state is not available before the module starts')
			return state
		},
		get subscriptions() {
			const subscriptions = source.feedbackHandler?.subscriptions
			if (!subscriptions) throw new Error('The feedback subscriptions are not available before the module starts')
			return subscriptions
		},
		get transitions() {
			return source.transitions
		},
		send: async (path, value, preferFloat) => source.connection?.sendCommand(path, value, preferFloat),
		get: async (path) => source.stateHandler?.getNodeData(path),
		getAndWait: async (path) => (await source.stateHandler?.getAndWait(path)) ?? false,
		ensureLoaded: (path, arg) => source.stateHandler?.ensureLoaded(path, arg),
	}
}
