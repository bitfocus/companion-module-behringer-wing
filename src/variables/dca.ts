import type { ModelSpec } from '../models/types.js'
import type { VariableDefinition } from './index.js'
import { asIs, colorNumber, level } from './format.js'
import { stripPath } from '../paths/index.js'

export function getDcaVariables(model: ModelSpec): VariableDefinition[] {
	const variables: VariableDefinition[] = []

	for (let dca = 1; dca <= model.dcas; dca++) {
		variables.push({
			variableId: `dca${dca}_name`,
			name: `DCA ${dca} Name`,
			path: stripPath({ kind: 'dca', index: dca }, 'name'),
			format: asIs,
		})
		variables.push({
			variableId: `dca${dca}_mute`,
			name: `DCA ${dca} Mute`,
			path: stripPath({ kind: 'dca', index: dca }, 'mute'),
			format: asIs,
		})
		variables.push({
			variableId: `dca${dca}_level`,
			name: `DCA ${dca} Level`,
			path: stripPath({ kind: 'dca', index: dca }, 'fader'),
			format: level,
		})

		variables.push({
			variableId: `dca${dca}_color`,
			name: `DCA ${dca} Color`,
			path: stripPath({ kind: 'dca', index: dca }, 'color'),
			format: colorNumber,
		})
	}

	return variables
}
