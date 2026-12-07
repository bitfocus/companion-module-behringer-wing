import type { ModelSpec } from '../models/types.js'
import type { VariableDefinition } from './index.js'
import { asIs, colorNumber, gain, level, mutedWhenOff, pan, toNumber } from './format.js'
import { sendPath, stripPath } from '../paths/index.js'

export function getChannelVariables(model: ModelSpec): VariableDefinition[] {
	const variables: VariableDefinition[] = []

	for (let ch = 1; ch <= model.channels; ch++) {
		variables.push({
			variableId: `ch${ch}_name`,
			name: `Channel ${ch} Name`,
			path: stripPath({ kind: 'ch', index: ch }, 'shownName'),
			format: asIs,
		})
		variables.push({
			variableId: `ch${ch}_gain`,
			name: `Channel ${ch} Gain`,
			path: stripPath({ kind: 'ch', index: ch }, 'gain'),
			format: gain,
		})
		variables.push({
			variableId: `ch${ch}_phantom`,
			name: `Channel ${ch} Phantom Power`,
			path: stripPath({ kind: 'ch', index: ch }, 'phantom'),
			format: asIs,
		})
		variables.push({
			variableId: `ch${ch}_mute`,
			name: `Channel ${ch} Mute`,
			path: stripPath({ kind: 'ch', index: ch }, 'mute'),
			format: asIs,
		})
		variables.push({
			variableId: `ch${ch}_level`,
			name: `Channel ${ch} Level`,
			path: stripPath({ kind: 'ch', index: ch }, 'fader'),
			format: level,
		})
		variables.push({
			variableId: `ch${ch}_effective_level`,
			name: `Channel ${ch} Effective Level`,
			path: stripPath({ kind: 'ch', index: ch }, 'effectiveFader'),
			format: level,
		})
		variables.push({
			variableId: `ch${ch}_pan`,
			name: `Channel ${ch} Pan`,
			path: stripPath({ kind: 'ch', index: ch }, 'pan'),
			format: pan,
		})
		variables.push({
			variableId: `ch${ch}_color`,
			name: `Channel ${ch} Color`,
			path: stripPath({ kind: 'ch', index: ch }, 'shownColor'),
			format: colorNumber,
		})
	}

	return variables
}

export function getChannelSendVariables(model: ModelSpec): VariableDefinition[] {
	const variables: VariableDefinition[] = []

	for (let ch = 1; ch <= model.channels; ch++) {
		for (let bus = 1; bus <= model.busses; bus++) {
			variables.push({
				variableId: `ch${ch}_bus${bus}_mute`,
				name: `Channel ${ch} to Bus ${bus} Mute`,
				path: sendPath({ kind: 'ch', index: ch }, { kind: 'bus', index: bus }, 'on'),
				format: mutedWhenOff,
			})
			variables.push({
				variableId: `ch${ch}_bus${bus}_level`,
				name: `Channel ${ch} to Bus ${bus} Level`,
				path: sendPath({ kind: 'ch', index: ch }, { kind: 'bus', index: bus }, 'lvl'),
				format: level,
			})
			variables.push({
				variableId: `ch${ch}_bus${bus}_pan`,
				name: `Channel ${ch} to Bus ${bus} Pan`,
				path: sendPath({ kind: 'ch', index: ch }, { kind: 'bus', index: bus }, 'pan'),
				format: pan,
			})
			variables.push({
				variableId: `ch${ch}_bus${bus}_pan_link`,
				name: `Channel ${ch} to Bus ${bus} Pan Link`,
				path: sendPath({ kind: 'ch', index: ch }, { kind: 'bus', index: bus }, 'plink'),
				format: toNumber,
			})
			variables.push({
				variableId: `ch${ch}_bus${bus}_pre_always_on`,
				name: `Channel ${ch} to Bus ${bus} Pre Always On`,
				path: sendPath({ kind: 'ch', index: ch }, { kind: 'bus', index: bus }, 'pon'),
				format: toNumber,
			})
		}
		for (let main = 1; main <= model.mains; main++) {
			variables.push({
				variableId: `ch${ch}_main${main}_mute`,
				name: `Channel ${ch} to Main ${main} Mute`,
				path: sendPath({ kind: 'ch', index: ch }, { kind: 'main', index: main }, 'on'),
				format: mutedWhenOff,
			})
			variables.push({
				variableId: `ch${ch}_main${main}_level`,
				name: `Channel ${ch} to Main ${main} Level`,
				path: sendPath({ kind: 'ch', index: ch }, { kind: 'main', index: main }, 'lvl'),
				format: level,
			})
		}
		for (let mtx = 1; mtx <= model.matrices; mtx++) {
			variables.push({
				variableId: `ch${ch}_mtx${mtx}_mute`,
				name: `Channel ${ch} to Matrix ${mtx} Mute`,
				path: sendPath({ kind: 'ch', index: ch }, { kind: 'mtx', index: mtx }, 'on'),
				format: mutedWhenOff,
			})
			variables.push({
				variableId: `ch${ch}_mtx${mtx}_level`,
				name: `Channel ${ch} to Matrix ${mtx} Level`,
				path: sendPath({ kind: 'ch', index: ch }, { kind: 'mtx', index: mtx }, 'lvl'),
				format: level,
			})
			variables.push({
				variableId: `ch${ch}_mtx${mtx}_pan`,
				name: `Channel ${ch} to Matrix ${mtx} Pan`,
				path: sendPath({ kind: 'ch', index: ch }, { kind: 'mtx', index: mtx }, 'pan'),
				format: pan,
			})
			variables.push({
				variableId: `ch${ch}_mtx${mtx}_pan_link`,
				name: `Channel ${ch} to Matrix ${mtx} Pan Link`,
				path: sendPath({ kind: 'ch', index: ch }, { kind: 'mtx', index: mtx }, 'plink'),
				format: toNumber,
			})
			variables.push({
				variableId: `ch${ch}_mtx${mtx}_pre_always_on`,
				name: `Channel ${ch} to Matrix ${mtx} Pre Always On`,
				path: sendPath({ kind: 'ch', index: ch }, { kind: 'mtx', index: mtx }, 'pon'),
				format: toNumber,
			})
		}
	}

	return variables
}
