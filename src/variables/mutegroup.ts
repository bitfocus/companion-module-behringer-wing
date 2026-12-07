import type { ModelSpec } from '../models/types.js'
import type { VariableDefinition } from './index.js'
import { asIs } from './format.js'
import { stripPath } from '../paths/index.js'

export function getMuteGroupVariables(model: ModelSpec): VariableDefinition[] {
	const variables: VariableDefinition[] = []

	for (let mgrp = 1; mgrp <= model.mutegroups; mgrp++) {
		variables.push({
			variableId: `mgrp${mgrp}_name`,
			name: `Mutegroup ${mgrp} Name`,
			path: stripPath({ kind: 'mgrp', index: mgrp }, 'name'),
			format: asIs,
		})
		variables.push({
			variableId: `mgrp${mgrp}_mute`,
			name: `Mutegroup ${mgrp} Mute`,
			path: stripPath({ kind: 'mgrp', index: mgrp }, 'mute'),
			format: asIs,
		})
	}

	return variables
}
