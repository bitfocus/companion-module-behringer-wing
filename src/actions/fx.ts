import type { CompanionActionDefinitions, CompanionInputFieldDropdown } from '@companion-module/base'
import type { ActionSchema, InstanceBaseExt } from '../types.js'
import type { WingConfig } from '../config.js'
import { FxCommands } from '../commands/fx.js'
import { GetDropdown } from '../choices/common.js'
import { getIdLabelPair } from '../choices/utils.js'
import { StateUtil } from '../state/index.js'
import * as ActionUtil from './utils.js'
import { DELAY_TIME_RANGES } from '../handlers/tap-tempo.js'

export enum FxActionId {
	TapTempo = 'fx-tap-tempo',
}

export type FxActionSchemas = {
	[FxActionId.TapTempo]: ActionSchema<{ fx: string }>
}

export const FX_SLOTS = 16

/** The "FX Slot" dropdown (option id `fx`), shared by the FX actions and feedbacks. */
export function fxSlotDropdown(): CompanionInputFieldDropdown<'fx'> {
	return GetDropdown(
		'FX Slot',
		'fx',
		Array.from({ length: FX_SLOTS }, (_, i) => getIdLabelPair(`${i + 1}`, `FX ${i + 1}`)),
		'1',
	)
}

/**
 * Build the FX actions.
 *
 * @param self Module instance; its connection sends commands, its state handler supplies the loaded FX models and its tap tempo keeps the tap times.
 * @returns The action definitions, keyed by {@link FxActionId}.
 * @throws If the instance has no state yet.
 *
 * Tap times live on the instance, so rebuilding the actions keeps a measurement going.
 */
export function createFxActions(self: InstanceBaseExt<WingConfig>): CompanionActionDefinitions<FxActionSchemas> {
	const send = self.connection!.sendCommand.bind(self.connection)
	const state = self.stateHandler?.state
	if (!state) throw new Error('State handler or state is not available')
	const ensureLoaded = self.stateHandler!.ensureLoaded.bind(self.stateHandler)

	const actions: CompanionActionDefinitions<FxActionSchemas> = {
		[FxActionId.TapTempo]: {
			name: 'FX Tap Tempo',
			description: 'Set the delay time of a delay FX by tapping the button in tempo',
			options: [fxSlotDropdown()],
			callback: async (event) => {
				const fx = ActionUtil.getNumberWithVariables(event, 'fx')
				const average = self.tapTempo.tap(fx)
				if (average === undefined) return

				const model = StateUtil.getStringFromState(FxCommands.Model(fx), state)
				if (model === undefined) {
					ensureLoaded(FxCommands.Model(fx))
					self.logger?.debug(`Tap tempo: model of FX ${fx} not known yet`)
					return
				}
				const range = DELAY_TIME_RANGES.get(model)
				if (!range) {
					self.logger?.warn(`Tap tempo: FX ${fx} holds ${model}, which has no delay time`)
					return
				}
				const time = Math.min(range.max, Math.max(range.min, Math.round(average)))
				await send(FxCommands.Time(fx), time, true)
			},
			subscribe: (event) => {
				ensureLoaded(FxCommands.Model(ActionUtil.getNumberWithVariables(event, 'fx')))
			},
			optionsToMonitorForSubscribe: ['fx'],
		},
	}

	return actions
}
