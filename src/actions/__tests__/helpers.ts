import type { CompanionActionDefinitions, CompanionActionInfo, CompanionOptionValues } from '@companion-module/base'
import { createActions } from '../index.js'
import { actionEvent, callbackContext, createFakeInstance, type FakeInstance } from '../../__tests__/mock/instance.js'
import type { WingModel } from '../../models/types.js'

type SubscribeHook = (event: CompanionActionInfo, context: never) => void | Promise<void>

export interface ActionHarness {
	fake: FakeInstance
	actions: CompanionActionDefinitions
	/** Runs the action's callback and returns its result */
	run: (actionId: string, options?: CompanionOptionValues) => Promise<unknown>
	subscribe: (actionId: string, options: CompanionOptionValues) => Promise<void>
}

export function setupActions(model?: WingModel): ActionHarness {
	const fake = createFakeInstance(model)
	const actions = createActions(fake.self)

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

	return { fake, actions, run, subscribe }
}

export const instant = { fadeDuration: 0, fadeAlgorithm: 'linear', fadeType: 'ease-in-out' }
