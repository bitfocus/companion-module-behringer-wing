import type { CompanionOptionValues, InstanceTypes, JsonValue } from '@companion-module/base'
import type { WingActionSchemas } from './actions/index.js'
import type { WingFeedbackSchemas } from './feedbacks/index.js'
import type { WingConfig } from './config.js'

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
