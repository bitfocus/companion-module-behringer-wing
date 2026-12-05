import type { ModelSpec } from '../models/types.js'
import type { VariableDefinition } from './index.js'
import { sendPath, stripPath } from '../paths/index.js'

export function getBusVariables(model: ModelSpec): VariableDefinition[] {
	const variables: VariableDefinition[] = []

	for (let bus = 1; bus <= model.busses; bus++) {
		variables.push({
			variableId: `bus${bus}_name`,
			name: `Bus ${bus} Name`,
			path: stripPath({ kind: 'bus', index: bus }, 'name'),
		})
		variables.push({
			variableId: `bus${bus}_mute`,
			name: `Bus ${bus} Mute`,
			path: stripPath({ kind: 'bus', index: bus }, 'mute'),
		})
		variables.push({
			variableId: `bus${bus}_level`,
			name: `Bus ${bus} Level`,
			path: stripPath({ kind: 'bus', index: bus }, 'fader'),
		})
		variables.push({
			variableId: `bus${bus}_effective_level`,
			name: `Bus ${bus} Effective Level`,
			path: stripPath({ kind: 'bus', index: bus }, 'effectiveFader'),
		})
		variables.push({
			variableId: `bus${bus}_pan`,
			name: `Bus ${bus} Pan`,
			path: stripPath({ kind: 'bus', index: bus }, 'pan'),
		})
		variables.push({
			variableId: `bus${bus}_color`,
			name: `Bus ${bus} Color`,
			path: stripPath({ kind: 'bus', index: bus }, 'color'),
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
			})
			variables.push({
				variableId: `bus${bus}_main${main}_level`,
				name: `Bus ${bus} to Main ${main} Level`,
				path: sendPath({ kind: 'bus', index: bus }, { kind: 'main', index: main }, 'lvl'),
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
			})
			variables.push({
				variableId: `bus${bus}_bus${send}_level`,
				name: `Bus ${bus} to Bus ${send} Level`,
				path: sendPath({ kind: 'bus', index: bus }, { kind: 'bus', index: send }, 'lvl'),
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
			})
			variables.push({
				variableId: `bus${bus}_mtx${mtx}_level`,
				name: `Bus ${bus} to Matrix ${mtx} Level`,
				path: sendPath({ kind: 'bus', index: bus }, { kind: 'mtx', index: mtx }, 'lvl'),
			})
		}
	}

	return variables
}
