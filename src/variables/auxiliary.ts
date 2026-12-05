import type { ModelSpec } from '../models/types.js'
import type { VariableDefinition } from './index.js'
import { sendPath, stripPath } from '../paths/index.js'

export function getAuxVariables(model: ModelSpec): VariableDefinition[] {
	const variables: VariableDefinition[] = []

	for (let aux = 1; aux <= model.auxes; aux++) {
		variables.push({
			variableId: `aux${aux}_name`,
			name: `Aux ${aux} Name`,
			path: stripPath({ kind: 'aux', index: aux }, 'shownName'),
		})
		variables.push({
			variableId: `aux${aux}_gain`,
			name: `Aux ${aux} Gain`,
			path: stripPath({ kind: 'aux', index: aux }, 'gain'),
		})
		variables.push({
			variableId: `aux${aux}_phantom`,
			name: `Aux ${aux} Phantom Power`,
			path: stripPath({ kind: 'aux', index: aux }, 'phantom'),
		})
		variables.push({
			variableId: `aux${aux}_mute`,
			name: `Aux ${aux} Mute`,
			path: stripPath({ kind: 'aux', index: aux }, 'mute'),
		})
		variables.push({
			variableId: `aux${aux}_level`,
			name: `Aux ${aux} Level`,
			path: stripPath({ kind: 'aux', index: aux }, 'fader'),
		})
		variables.push({
			variableId: `aux${aux}_effective_level`,
			name: `Aux ${aux} Effective Level`,
			path: stripPath({ kind: 'aux', index: aux }, 'effectiveFader'),
		})
		variables.push({
			variableId: `aux${aux}_pan`,
			name: `Aux ${aux} Pan`,
			path: stripPath({ kind: 'aux', index: aux }, 'pan'),
		})
		variables.push({
			variableId: `aux${aux}_color`,
			name: `Aux ${aux} Color`,
			path: stripPath({ kind: 'aux', index: aux }, 'shownColor'),
		})
	}

	return variables
}

export function getAuxSendVariables(model: ModelSpec): VariableDefinition[] {
	const variables: VariableDefinition[] = []

	for (let aux = 1; aux <= model.auxes; aux++) {
		for (let main = 1; main <= model.mains; main++) {
			variables.push({
				variableId: `aux${aux}_main${main}_mute`,
				name: `Aux ${aux} to Main ${main} Mute`,
				path: sendPath({ kind: 'aux', index: aux }, { kind: 'main', index: main }, 'on'),
			})
			variables.push({
				variableId: `aux${aux}_main${main}_level`,
				name: `Aux ${aux} to Main ${main} Level`,
				path: sendPath({ kind: 'aux', index: aux }, { kind: 'main', index: main }, 'lvl'),
			})
		}
		for (let bus = 1; bus <= model.busses; bus++) {
			variables.push({
				variableId: `aux${aux}_bus${bus}_mute`,
				name: `Aux ${aux} to Bus ${bus} Mutes`,
				path: sendPath({ kind: 'aux', index: aux }, { kind: 'bus', index: bus }, 'on'),
			})
			variables.push({
				variableId: `aux${aux}_bus${bus}_level`,
				name: `Aux ${aux} to Bus ${bus} Level`,
				path: sendPath({ kind: 'aux', index: aux }, { kind: 'bus', index: bus }, 'lvl'),
			})
			variables.push({
				variableId: `aux${aux}_bus${bus}_pan`,
				name: `Aux ${aux} to Bus ${bus} Pan`,
				path: sendPath({ kind: 'aux', index: aux }, { kind: 'bus', index: bus }, 'pan'),
			})
			variables.push({
				variableId: `aux${aux}_bus${bus}_pan_link`,
				name: `Aux ${aux} to Bus ${bus} Pan Link`,
				path: sendPath({ kind: 'aux', index: aux }, { kind: 'bus', index: bus }, 'plink'),
			})
			variables.push({
				variableId: `aux${aux}_bus${bus}_pre_always_on`,
				name: `Aux ${aux} to Bus ${bus} Pre Always On`,
				path: sendPath({ kind: 'aux', index: aux }, { kind: 'bus', index: bus }, 'pon'),
			})
		}
		for (let mtx = 1; mtx <= model.matrices; mtx++) {
			variables.push({
				variableId: `aux${aux}_mtx${mtx}_mute`,
				name: `Aux ${aux} to Matrix ${mtx} Mute`,
				path: sendPath({ kind: 'aux', index: aux }, { kind: 'mtx', index: mtx }, 'on'),
			})
			variables.push({
				variableId: `aux${aux}_mtx${mtx}_level`,
				name: `Aux ${aux} to Matrix ${mtx} Level`,
				path: sendPath({ kind: 'aux', index: aux }, { kind: 'mtx', index: mtx }, 'lvl'),
			})
			variables.push({
				variableId: `aux${aux}_mtx${mtx}_pan`,
				name: `Aux ${aux} to Matrix ${mtx} Pan`,
				path: sendPath({ kind: 'aux', index: aux }, { kind: 'mtx', index: mtx }, 'pan'),
			})
			variables.push({
				variableId: `aux${aux}_mtx${mtx}_pan_link`,
				name: `Aux ${aux} to Matrix ${mtx} Pan Link`,
				path: sendPath({ kind: 'aux', index: aux }, { kind: 'mtx', index: mtx }, 'plink'),
			})
			variables.push({
				variableId: `aux${aux}_mtx${mtx}_pre_always_on`,
				name: `Aux ${aux} to Matrix ${mtx} Pre Always On`,
				path: sendPath({ kind: 'aux', index: aux }, { kind: 'mtx', index: mtx }, 'pon'),
			})
		}
	}

	return variables
}
