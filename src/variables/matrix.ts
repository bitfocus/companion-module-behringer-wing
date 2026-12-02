import type { ModelSpec } from '../models/types.js'
import type { VariableDefinition } from './index.js'
import * as Commands from '../commands/index.js'

export function getMatrixVariables(model: ModelSpec): VariableDefinition[] {
	const variables: VariableDefinition[] = []

	for (let mtx = 1; mtx <= model.matrices; mtx++) {
		variables.push({
			variableId: `mtx${mtx}_name`,
			name: `Matrix ${mtx} Name`,
			path: Commands.Matrix.RealName(mtx),
		})
		variables.push({
			variableId: `mtx${mtx}_mute`,
			name: `Matrix ${mtx} Mute`,
			path: Commands.Matrix.Mute(mtx),
		})
		variables.push({
			variableId: `mtx${mtx}_level`,
			name: `Matrix ${mtx} Level`,
			path: Commands.Matrix.Fader(mtx),
		})
		variables.push({
			variableId: `mtx${mtx}_effective_level`,
			name: `Matrix ${mtx} Effective Level`,
			path: Commands.Matrix.EffectiveFader(mtx),
		})
		variables.push({
			variableId: `mtx${mtx}_pan`,
			name: `Matrix ${mtx} Pan`,
			path: Commands.Matrix.Pan(mtx),
		})

		variables.push({
			variableId: `mtx${mtx}_color`,
			name: `Matrix ${mtx} Color`,
			path: Commands.Matrix.RealColor(mtx),
		})
	}

	return variables
}
