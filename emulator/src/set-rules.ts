import type osc from 'osc'
import type { Problem } from './log.ts'
import { snapToStep } from './steps.ts'
import type { Definition, Value } from './tree.ts'

export interface SetOutcome {
	/** Undefined when the Set is ignored. */
	value?: Value
	problem?: Problem
}

/** What a Set with this argument stores, following the console's conversion rules. `current` enables the `,i -1` toggle. */
export function applySet(definition: Definition, arg: osc.MetaArgument, current?: Value): SetOutcome {
	switch (definition.type) {
		case 'float':
		case 'int': {
			if (current !== undefined && isToggle(definition, arg)) return { value: current === 1 ? 0 : 1 }
			const parsed = parseNumber(definition, arg)
			if (parsed === undefined) return { problem: 'ignored' }
			const rounded = definition.type === 'int' ? Math.round(parsed) : parsed
			const clamped = Math.min(Math.max(rounded, definition.min), definition.max)
			const value = definition.type === 'float' ? snapToStep(definition, clamped) : clamped
			return clamped === rounded ? { value } : { value, problem: 'clamped' }
		}
		case 'string':
			return arg.type === 's' ? { value: arg.value } : { problem: 'ignored' }
		case 'enum': {
			if (arg.type === 's') {
				const item = definition.items.find((i) => i.toLowerCase() === arg.value.toLowerCase())
				return item === undefined ? { problem: 'ignored' } : { value: item }
			}
			if (arg.type === 'i' || arg.type === 'f') {
				const item = Number.isInteger(arg.value) ? definition.items[arg.value] : undefined
				return item === undefined ? { problem: 'ignored' } : { value: item }
			}
			return { problem: 'ignored' }
		}
	}
}

/** What a value typed at the console surface stores; it is in the terms a Get reports. */
export function applyConsoleValue(definition: Definition, arg: osc.MetaArgument): SetOutcome {
	if (definition.type !== 'int' || !definition.readOffset) return applySet(definition, arg)
	const reported = parseNumber(definition, arg)
	if (reported === undefined) return { problem: 'ignored' }
	return applySet(definition, { type: 'f', value: reported - definition.readOffset })
}

function parseNumber(definition: Definition & { min: number }, arg: osc.MetaArgument): number | undefined {
	if (arg.type === 'i' || arg.type === 'f') return arg.value
	if (arg.type !== 's') return undefined
	if (arg.value.trim() === '-oo') return definition.min
	const parsed = Number(arg.value)
	return arg.value.trim() === '' || Number.isNaN(parsed) ? undefined : parsed
}

function isToggle(definition: Definition, arg: osc.MetaArgument): boolean {
	return (
		definition.type === 'int' && definition.min === 0 && definition.max === 1 && arg.type === 'i' && arg.value === -1
	)
}
