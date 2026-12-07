import type { ModelSpec } from '../models/types.js'
import type { VariableDefinition } from './index.js'
import { asIs, colorNumber, level, mutedWhenOff, pan } from './format.js'
import { sendPath, stripPath } from '../paths/index.js'

export function getBusVariables(model: ModelSpec): VariableDefinition[] {
	const variables: VariableDefinition[] = []

	for (let bus = 1; bus <= model.busses; bus++) {
		variables.push({
			variableId: `bus${bus}_name`,
			name: `Bus ${bus} Name`,
			path: stripPath({ kind: 'bus', index: bus }, 'name'),
			format: asIs,
		})
		variables.push({
			variableId: `bus${bus}_mute`,
			name: `Bus ${bus} Mute`,
			path: stripPath({ kind: 'bus', index: bus }, 'mute'),
			format: asIs,
		})
		variables.push({
			variableId: `bus${bus}_level`,
			name: `Bus ${bus} Level`,
			path: stripPath({ kind: 'bus', index: bus }, 'fader'),
			format: level,
		})
		variables.push({
			variableId: `bus${bus}_effective_level`,
			name: `Bus ${bus} Effective Level`,
			path: stripPath({ kind: 'bus', index: bus }, 'effectiveFader'),
			format: level,
		})
		variables.push({
			variableId: `bus${bus}_pan`,
			name: `Bus ${bus} Pan`,
			path: stripPath({ kind: 'bus', index: bus }, 'pan'),
			format: pan,
		})
		variables.push({
			variableId: `bus${bus}_color`,
			name: `Bus ${bus} Color`,
			path: stripPath({ kind: 'bus', index: bus }, 'color'),
			format: colorNumber,
		})
	}

	return variables
}

export function getBusSendVariables(model: ModelSpec): VariableDefinition[] {
	const variables: VariableDefinition[] = []

	for (let bus = 1; bus <= model.busses; bus++) {
		for (let main = 1; main <= model.mains; main++) {
			variables.push({
				variableId: `bus${bus}_main${main}_mute`,
				name: `Bus ${bus} to Main ${main} Mute`,
				path: sendPath({ kind: 'bus', index: bus }, { kind: 'main', index: main }, 'on'),
				format: mutedWhenOff,
			})
			variables.push({
				variableId: `bus${bus}_main${main}_level`,
				name: `Bus ${bus} to Main ${main} Level`,
				path: sendPath({ kind: 'bus', index: bus }, { kind: 'main', index: main }, 'lvl'),
				format: level,
			})
		}
		for (let send = 1; send <= model.busses; send++) {
			if (bus == send) {
				continue
			}
			variables.push({
				variableId: `bus${bus}_bus${send}_mute`,
				name: `Bus ${bus} to Bus ${send} Mute`,
				path: sendPath({ kind: 'bus', index: bus }, { kind: 'bus', index: send }, 'on'),
				format: mutedWhenOff,
			})
			variables.push({
				variableId: `bus${bus}_bus${send}_level`,
				name: `Bus ${bus} to Bus ${send} Level`,
				path: sendPath({ kind: 'bus', index: bus }, { kind: 'bus', index: send }, 'lvl'),
				format: level,
			})
			// No path: bus-to-bus sends only have on, lvl and pre, so there is nothing to prefetch.
			variables.push({
				variableId: `bus${bus}_bus${send}_pan`,
				name: `Bus ${bus} to Bus ${send} Pan`,
			})
		}
		for (let mtx = 1; mtx <= model.matrices; mtx++) {
			variables.push({
				variableId: `bus${bus}_mtx${mtx}_mute`,
				name: `Bus ${bus} to Matrix ${mtx} Mute`,
				path: sendPath({ kind: 'bus', index: bus }, { kind: 'mtx', index: mtx }, 'on'),
				format: mutedWhenOff,
			})
			variables.push({
				variableId: `bus${bus}_mtx${mtx}_level`,
				name: `Bus ${bus} to Matrix ${mtx} Level`,
				path: sendPath({ kind: 'bus', index: bus }, { kind: 'mtx', index: mtx }, 'lvl'),
				format: level,
			})
		}
	}

	return variables
}
