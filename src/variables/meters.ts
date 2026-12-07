import type { ModelSpec } from '../models/types.js'
import { buildMeterPlan, meterVariableIds, type MeterKind } from '../meters/plan.js'
import type { VariableDefinition } from './index.js'

const STRIP_LABELS: Record<MeterKind, string> = { ch: 'Channel', aux: 'Aux', bus: 'Bus', main: 'Main', mtx: 'Matrix' }
const WORD_LABELS = ['Input Left', 'Input Right', 'Output Left', 'Output Right']

/**
 * Meter variables of every strip of one kind. They have no OSC path, since the Meter Stream sets them.
 * @returns a variable source for `VariableGroups`
 */
export function meterVariables(kind: MeterKind): (model: ModelSpec) => VariableDefinition[] {
	return (model) =>
		buildMeterPlan([kind], model).strips.flatMap((strip) =>
			meterVariableIds(strip).map((variableId, w) => ({
				variableId,
				name: `${STRIP_LABELS[kind]} ${strip.index} Meter ${WORD_LABELS[w]}`,
			})),
		)
}
