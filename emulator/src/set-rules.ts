import type osc from 'osc'
import type { Problem } from './log.ts'
import { snapToStep } from './steps.ts'
import { FADER_FLOOR } from './schema-tree.ts'
import { clampToRange, type Definition, type FloatDefinition, type IntDefinition, type Value } from './tree.ts'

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
			if (definition.type === 'float' && arg.type === 'i') return { problem: 'ignored' }
			if (current !== undefined && isToggle(definition, arg)) return { value: current === 1 ? 0 : 1 }
			const parsed = parseNumber(definition, arg)
			if (parsed === undefined) {
				// The console takes text it cannot read as the bottom of the range
				return arg.type === 's' ? { value: definition.min, problem: 'clamped' } : { problem: 'ignored' }
			}
			return storeNumber(definition, parsed)
		}
		case 'string':
			return arg.type === 's' ? { value: arg.value } : { problem: 'ignored' }
		case 'enum': {
			if (arg.type === 's') {
				const item = definition.items.find((i) => i.toLowerCase() === arg.value.toLowerCase())
				return item === undefined ? { problem: 'ignored' } : { value: item }
			}
			if (arg.type === 'i' || arg.type === 'f') {
				const index = Math.round(arg.value)
				const clamped = Math.min(Math.max(index, 0), definition.items.length - 1)
				const value = definition.items[clamped]
				if (value === undefined) return { problem: 'ignored' }
				return clamped === index ? { value } : { value, problem: 'clamped' }
			}
			return { problem: 'ignored' }
		}
	}
}

/** What a value typed at the console surface stores; it is in the terms the console's ascii shows. */
export function applyConsoleValue(definition: Definition, arg: osc.MetaArgument): SetOutcome {
	if (definition.type !== 'int' && definition.type !== 'float') return applySet(definition, arg)
	const shown = parseNumber(definition, arg)
	if (shown === undefined) return { problem: 'ignored' }
	const offset = definition.type === 'int' ? (definition.displayOffset ?? 0) : 0
	return storeNumber(definition, shown - offset)
}

function storeNumber(definition: FloatDefinition | IntDefinition, parsed: number): SetOutcome {
	const rounded = definition.type === 'int' ? Math.round(parsed) : parsed
	const clamped = clampToRange(definition, rounded)
	let value = definition.type === 'float' ? snapToStep(definition, clamped) : clamped
	if (definition.type === 'float' && definition.scale === 'fader' && value <= FADER_FLOOR) value = definition.min
	return clamped === rounded ? { value } : { value, problem: 'clamped' }
}

/** A number from the argument, also from `-oo` or the console's k notation. */
function parseNumber(definition: Definition & { min: number }, arg: osc.MetaArgument): number | undefined {
	if (arg.type === 'i' || arg.type === 'f') return arg.value
	if (arg.type !== 's') return undefined
	const text = arg.value.trim()
	if (text === '-oo') return definition.min
	const kilo = /^(\d+)k(\d*)$/.exec(text)
	if (kilo) return Number(`${kilo[1]}.${kilo[2] || '0'}`) * 1000
	const parsed = Number(text)
	return text === '' || Number.isNaN(parsed) ? undefined : parsed
}

export function isToggle(definition: Definition, arg: osc.MetaArgument): boolean {
	return (
		definition.type === 'int' && definition.min === 0 && definition.max === 1 && arg.type === 'i' && arg.value === -1
	)
}
