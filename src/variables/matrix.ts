import type { ModelSpec } from '../models/types.js'
import type { VariableDefinition } from './index.js'
import { asIs, colorNumber, level, pan } from './format.js'
import { stripPath } from '../paths/index.js'

export function getMatrixVariables(model: ModelSpec): VariableDefinition[] {
	const variables: VariableDefinition[] = []

	for (let mtx = 1; mtx <= model.matrices; mtx++) {
		variables.push({
			variableId: `mtx${mtx}_name`,
			name: `Matrix ${mtx} Name`,
			path: stripPath({ kind: 'mtx', index: mtx }, 'shownName'),
			format: asIs,
		})
		variables.push({
			variableId: `mtx${mtx}_mute`,
			name: `Matrix ${mtx} Mute`,
			path: stripPath({ kind: 'mtx', index: mtx }, 'mute'),
			format: asIs,
		})
		variables.push({
			variableId: `mtx${mtx}_level`,
			name: `Matrix ${mtx} Level`,
			path: stripPath({ kind: 'mtx', index: mtx }, 'fader'),
			format: level,
		})
		variables.push({
			variableId: `mtx${mtx}_effective_level`,
			name: `Matrix ${mtx} Effective Level`,
			path: stripPath({ kind: 'mtx', index: mtx }, 'effectiveFader'),
			format: level,
		})
		variables.push({
			variableId: `mtx${mtx}_pan`,
			name: `Matrix ${mtx} Pan`,
			path: stripPath({ kind: 'mtx', index: mtx }, 'pan'),
			format: pan,
		})

		variables.push({
			variableId: `mtx${mtx}_color`,
			name: `Matrix ${mtx} Color`,
			path: stripPath({ kind: 'mtx', index: mtx }, 'shownColor'),
			format: colorNumber,
		})
	}

	return variables
}
