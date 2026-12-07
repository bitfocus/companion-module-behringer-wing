import type {
	CompanionActionDefinitions,
	CompanionActionEvent,
	CompanionActionInfo,
	CompanionOptionValues,
} from '@companion-module/base'
import { createActions } from '../index.js'
import { actionEvent, callbackContext, createFakeInstance, type FakeInstance } from '../../__tests__/mock/instance.js'
import type { WingModel } from '../../models/types.js'

type SubscribeHook = (event: CompanionActionInfo, context: never) => void | Promise<void>
type LearnHook = (event: CompanionActionEvent, context: never) => unknown

export interface ActionHarness {
	fake: FakeInstance
	actions: CompanionActionDefinitions
	/** Runs the action's callback and returns its result */
	run: (actionId: string, options?: CompanionOptionValues) => Promise<unknown>
	subscribe: (actionId: string, options: CompanionOptionValues) => Promise<void>
	/** Runs the action's learn hook and returns the options it learned */
	learn: (actionId: string, options: CompanionOptionValues) => Promise<unknown>
}

export function setupActions(model?: WingModel): ActionHarness {
	const fake = createFakeInstance(model)
	// Companion hands over options untyped, and the tests also pass invalid ones.
	const actions = createActions(fake.desk, fake.actionHooks) as unknown as CompanionActionDefinitions

	const definition = (actionId: string) => {
		const def = actions[actionId]
		if (!def) throw new Error(`No action '${actionId}'`)
		return def
	}

	const run = async (actionId: string, options: CompanionOptionValues = {}): Promise<unknown> => {
		return definition(actionId).callback(actionEvent(actionId, options), callbackContext)
	}

	const subscribe = async (actionId: string, options: CompanionOptionValues): Promise<void> => {
		const hook = (definition(actionId) as { subscribe?: SubscribeHook }).subscribe
		if (!hook) throw new Error(`Action '${actionId}' has no subscribe hook`)
		await hook(actionEvent(actionId, options), callbackContext)
	}

	const learn = async (actionId: string, options: CompanionOptionValues): Promise<unknown> => {
		const hook = (definition(actionId) as { learn?: LearnHook }).learn
		if (!hook) throw new Error(`Action '${actionId}' has no learn hook`)
		return hook(actionEvent(actionId, options), callbackContext)
	}

	return { fake, actions, run, subscribe, learn }
}

export const instant = { fadeDuration: 0, fadeAlgorithm: 'linear', fadeType: 'ease-in-out' }
