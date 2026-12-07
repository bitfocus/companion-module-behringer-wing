import type { CompanionOptionValues, InstanceBase, InstanceTypes, JsonValue } from '@companion-module/base'
import type { WingActionSchemas } from './actions/index.js'
import type { WingFeedbackSchemas } from './feedbacks/index.js'
import type { WingConfig } from './config.js'
import type { WingTransitions } from './handlers/transitions.js'
import type { TapTempo } from './handlers/tap-tempo.js'
import type { ConnectionStatus } from './handlers/connection-status.js'
import type { ModelSpec } from './models/types.js'
import type { ModuleLogger } from '@companion-module/base'
import type { DeskContext } from './desk-context.js'

// Partial: a preset may leave options out and a saved action may predate an option, so any option can be missing.
export type ActionSchema<O extends CompanionOptionValues> = { options: Partial<O> }
export type ActionSchemaWithResult<O extends CompanionOptionValues, R extends JsonValue> = {
	options: Partial<O>
	result: R
}
export type FeedbackSchema<T extends 'boolean' | 'value', O extends CompanionOptionValues> = {
	type: T
	options: Partial<O>
}

export interface WingTypes extends InstanceTypes {
	config: WingConfig
	secrets: undefined
	actions: WingActionSchemas
	feedbacks: WingFeedbackSchemas
}

export interface InstanceBaseExt<TConfig> extends InstanceBase<WingTypes> {
	config: TConfig
	transitions: WingTransitions
	tapTempo: TapTempo
	connectionStatus: ConnectionStatus
	// subscriptions: WingSubscriptions
	model: ModelSpec
	logger?: ModuleLogger
	desk: DeskContext

	connection?: import('./handlers/connection-handler.js').ConnectionHandler | undefined
	stateHandler?: import('./handlers/state-handler.js').StateHandler | undefined
	feedbackHandler?: import('./handlers/feedback-handler.js').FeedbackHandler | undefined
	variableHandler?: import('./handlers/variable-handler.js').VariableHandler | undefined
}
