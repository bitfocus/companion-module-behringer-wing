import type { ModelSpec } from '../models/types.js'
import type { VariableDefinition } from './index.js'
import { asIs, colorNumber, level, mutedWhenOff, pan } from './format.js'
import { sendPath, stripPath } from '../paths/index.js'

export function getMainVariables(model: ModelSpec): VariableDefinition[] {
	const variables: VariableDefinition[] = []

	for (let main = 1; main <= model.mains; main++) {
		variables.push({
			variableId: `main${main}_name`,
			name: `Main ${main} Name`,
			path: stripPath({ kind: 'main', index: main }, 'shownName'),
			format: asIs,
		})
		variables.push({
			variableId: `main${main}_mute`,
			name: `Main ${main} Mute`,
			path: stripPath({ kind: 'main', index: main }, 'mute'),
			format: asIs,
		})
		variables.push({
			variableId: `main${main}_level`,
			name: `Main ${main} Level`,
			path: stripPath({ kind: 'main', index: main }, 'fader'),
			format: level,
		})
		variables.push({
			variableId: `main${main}_effective_level`,
			name: `Main ${main} Effective Level`,
			path: stripPath({ kind: 'main', index: main }, 'effectiveFader'),
			format: level,
		})
		variables.push({
			variableId: `main${main}_pan`,
			name: `Main ${main} Pan`,
			path: stripPath({ kind: 'main', index: main }, 'pan'),
			format: pan,
		})
		variables.push({
			variableId: `main${main}_color`,
			name: `Main ${main} Color`,
			path: stripPath({ kind: 'main', index: main }, 'shownColor'),
			format: colorNumber,
		})
	}

	return variables
}

export function getMainSendVariables(model: ModelSpec): VariableDefinition[] {
	const variables: VariableDefinition[] = []

	for (let main = 1; main <= model.mains; main++) {
		for (let send = 1; send <= model.matrices; send++) {
			variables.push({
				variableId: `main${main}_mtx${send}_mute`,
				name: `Main ${main} to Matrix ${send} Mute`,
				path: sendPath({ kind: 'main', index: main }, { kind: 'mtx', index: send }, 'on'),
				format: mutedWhenOff,
			})
			variables.push({
				variableId: `main${main}_mtx${send}_level`,
				name: `Main ${main} to Matrix ${send} Level`,
				path: sendPath({ kind: 'main', index: main }, { kind: 'mtx', index: send }, 'lvl'),
				format: level,
			})
		}
	}

	return variables
}
