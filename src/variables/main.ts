import type { ModelSpec } from '../models/types.js'
import type { VariableDefinition } from './index.js'
import { sendPath, stripPath } from '../paths/index.js'

export function getMainVariables(model: ModelSpec): VariableDefinition[] {
	const variables: VariableDefinition[] = []

	for (let main = 1; main <= model.mains; main++) {
		variables.push({
			variableId: `main${main}_name`,
			name: `Main ${main} Name`,
			path: stripPath({ kind: 'main', index: main }, 'shownName'),
		})
		variables.push({
			variableId: `main${main}_mute`,
			name: `Main ${main} Mute`,
			path: stripPath({ kind: 'main', index: main }, 'mute'),
		})
		variables.push({
			variableId: `main${main}_level`,
			name: `Main ${main} Level`,
			path: stripPath({ kind: 'main', index: main }, 'fader'),
		})
		variables.push({
			variableId: `main${main}_effective_level`,
			name: `Main ${main} Effective Level`,
			path: stripPath({ kind: 'main', index: main }, 'effectiveFader'),
		})
		variables.push({
			variableId: `main${main}_pan`,
			name: `Main ${main} Pan`,
			path: stripPath({ kind: 'main', index: main }, 'pan'),
		})
		variables.push({
			variableId: `main${main}_color`,
			name: `Main ${main} Color`,
			path: stripPath({ kind: 'main', index: main }, 'shownColor'),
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
			})
			variables.push({
				variableId: `main${main}_mtx${send}_level`,
				name: `Main ${main} to Matrix ${send} Level`,
				path: sendPath({ kind: 'main', index: main }, { kind: 'mtx', index: send }, 'lvl'),
			})
		}
	}

	return variables
}
