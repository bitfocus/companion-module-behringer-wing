import type {
	CompanionAdvancedFeedbackDefinition,
	CompanionAdvancedFeedbackResult,
	CompanionBooleanFeedbackDefinition,
	CompanionOptionValues,
} from '@companion-module/base'
import { GetFeedbacksList } from '../index.js'
import type { FeedbackId } from '../utils.js'
import { callbackContext, feedbackEvent, type FakeInstance } from '../../__tests__/mock/instance.js'

export interface FeedbackRunner {
	definition: CompanionBooleanFeedbackDefinition
	/** Run the callback as Companion would, optionally as a different feedback instance */
	run: (
		options: CompanionOptionValues,
		previous?: CompanionOptionValues | null,
		instanceId?: string,
	) => Promise<boolean>
	unsubscribe: (options: CompanionOptionValues, instanceId?: string) => Promise<void>
}

export function getFeedback(fake: FakeInstance, id: FeedbackId): FeedbackRunner {
	const definition = GetFeedbacksList(fake.self)[id] as CompanionBooleanFeedbackDefinition
	const event = (options: CompanionOptionValues, previous: CompanionOptionValues | null, instanceId: string) => ({
		...feedbackEvent(id, options, previous),
		id: instanceId,
	})
	return {
		definition,
		run: async (options, previous = null, instanceId = 'feedback-1') =>
			definition.callback(event(options, previous, instanceId), callbackContext),
		unsubscribe: async (options, instanceId = 'feedback-1') => {
			await definition.unsubscribe?.(event(options, null, instanceId), callbackContext)
		},
	}
}

export interface AdvancedFeedbackRunner {
	definition: CompanionAdvancedFeedbackDefinition
	/** Run the callback as Companion would */
	run: (
		options: CompanionOptionValues,
		previous?: CompanionOptionValues | null,
	) => Promise<CompanionAdvancedFeedbackResult>
}

export function getAdvancedFeedback(fake: FakeInstance, id: FeedbackId): AdvancedFeedbackRunner {
	const definition = GetFeedbacksList(fake.self)[id] as CompanionAdvancedFeedbackDefinition
	return {
		definition,
		run: async (options, previous = null) =>
			definition.callback({ ...feedbackEvent(id, options, previous), type: 'advanced' }, callbackContext),
	}
}
