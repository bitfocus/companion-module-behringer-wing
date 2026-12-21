import type { ModelSpec } from '../models/types.js'
import type { VariableDefinition } from './index.js'
import type { VariableFormat } from './format.js'
import { asIs } from './format.js'
import { FxCommands } from '../commands/fx.js'
import { FX_SLOTS } from '../actions/fx.js'

const milliseconds: VariableFormat = (value) => Math.round(Number(value))

// A delay time of one beat, so a quarter note at 500 ms is 120 BPM
export const bpm: VariableFormat = (value) => {
	const ms = Number(value)
	return ms > 0 ? Math.round(60000 / ms) : ''
}

/**
 * The model and delay time of every FX slot, and the delay time as a tempo.
 * Only delay models have a delay time; for other models the time and tempo variables mean nothing.
 */
export function getFxVariables(_model: ModelSpec): VariableDefinition[] {
	const variables: VariableDefinition[] = []

	for (let fx = 1; fx <= FX_SLOTS; fx++) {
		variables.push(
			{ variableId: `fx${fx}_model`, name: `FX ${fx} Model`, path: FxCommands.Model(fx), format: asIs },
			{ variableId: `fx${fx}_time`, name: `FX ${fx} Delay Time (ms)`, path: FxCommands.Time(fx), format: milliseconds },
			{ variableId: `fx${fx}_bpm`, name: `FX ${fx} Tempo (BPM)`, path: FxCommands.Time(fx), format: bpm },
		)
	}

	return variables
}
