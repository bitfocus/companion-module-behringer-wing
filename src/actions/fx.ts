import type { CompanionActionDefinitions } from '@companion-module/base'
import type { CompanionActionWithCallback } from './common.js'
import type { InstanceBaseExt } from '../types.js'
import type { WingConfig } from '../config.js'
import { FxCommands } from '../commands/fx.js'
import { GetDropdown } from '../choices/common.js'
import { getIdLabelPair } from '../choices/utils.js'
import { StateUtil } from '../state/index.js'
import * as ActionUtil from './utils.js'

export enum FxActionId {
	TapTempo = 'fx-tap-tempo',
}

const FX_SLOTS = 16
const MAX_INTERVALS = 4
// The longest delay time any FX model accepts; a longer pause means the user started over
const RESET_GAP_MS = 3000

/** Range in milliseconds of the TIME parameter, for each FX model that has one */
const DELAY_TIME_RANGES = new Map<string, { min: number; max: number }>([
	['ST-DL', { min: 1, max: 3000 }],
	['DEL/REV', { min: 1, max: 3000 }],
	['TAP-DL', { min: 1, max: 2000 }],
	['TAPE-DL', { min: 60, max: 650 }],
])

// Outlives the action definitions, which the module rebuilds whenever desk state changes
const tapsByInstance = new WeakMap<object, Map<number, number[]>>()

/**
 * Build the FX actions.
 *
 * @param self Module instance; its connection sends commands and its state handler supplies the loaded FX models.
 * @returns The action definitions, keyed by {@link FxActionId}.
 * @throws If the instance has no state yet.
 *
 * Tap tempo timestamps are kept per instance and FX slot across calls, so rebuilding the actions keeps a measurement going.
 */
export function createFxActions(self: InstanceBaseExt<WingConfig>): CompanionActionDefinitions {
	const send = self.connection!.sendCommand.bind(self.connection)
	const state = self.stateHandler?.state
	if (!state) throw new Error('State handler or state is not available')
	const ensureLoaded = self.stateHandler!.ensureLoaded.bind(self.stateHandler)
	let tapsBySlot = tapsByInstance.get(self)
	if (!tapsBySlot) {
		tapsBySlot = new Map()
		tapsByInstance.set(self, tapsBySlot)
	}

	const actions: { [id in FxActionId]: CompanionActionWithCallback | undefined } = {
		[FxActionId.TapTempo]: {
			name: 'FX Tap Tempo',
			description: 'Set the delay time of a delay FX by tapping the button in tempo',
			options: [
				GetDropdown(
					'FX Slot',
					'fx',
					Array.from({ length: FX_SLOTS }, (_, i) => getIdLabelPair(`${i + 1}`, `FX ${i + 1}`)),
					'1',
				),
			],
			callback: async (event) => {
				const fx = ActionUtil.getNumberWithVariables(event, 'fx')
				const now = Date.now()
				const previous = tapsBySlot.get(fx) ?? []
				const isNewMeasurement = previous.length === 0 || now - previous[previous.length - 1] > RESET_GAP_MS
				const taps = [...(isNewMeasurement ? [] : previous), now].slice(-(MAX_INTERVALS + 1))
				tapsBySlot.set(fx, taps)
				if (taps.length < 2) return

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
				const average = (taps[taps.length - 1] - taps[0]) / (taps.length - 1)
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
