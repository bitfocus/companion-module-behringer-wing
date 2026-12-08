import type { MetaArgument } from 'osc'
import type { NodeDefinition } from './protocol.js'

export type NativeValue =
	{ type: 'i'; value: number } | { type: 'f'; value: number } | { type: 's'; value: string } | { type: 'click' }

const FADER_OFF_DB = -144
const OSC_TOGGLE = -1

function numberOf(arg: MetaArgument): number | undefined {
	if (arg.type === 'i' || arg.type === 'f') return arg.value
	if (arg.type !== 's') return undefined
	if (arg.value.trim() === '-oo') return FADER_OFF_DB
	const kilo = /^(\d+)k(\d+)$/.exec(arg.value)
	const n = kilo ? parseFloat(`${kilo[1]}.${kilo[2]}`) * 1000 : Number(arg.value)
	return arg.value.trim() === '' || isNaN(n) ? undefined : n
}

function itemAt(definition: NodeDefinition, index: number): string | undefined {
	const items = definition.items ?? []
	if (items.length === 0) return undefined
	return String(items[Math.min(Math.max(Math.round(index), 0), items.length - 1)].item)
}

export function toOscArg(definition: NodeDefinition, value: MetaArgument): MetaArgument {
	switch (definition.type) {
		case 'int': {
			const n = numberOf(value)
			return n === undefined ? value : { type: 'i', value: Math.round(n) - (definition.min ?? 0) }
		}
		case 'linf':
		case 'logf':
		case 'fdr':
		case 'fenum': {
			const n = numberOf(value)
			return n === undefined ? value : { type: 'f', value: n }
		}
		case 'enum':
			if (value.type === 'i') return { type: 's', value: itemAt(definition, value.value) ?? String(value.value) }
			return value
		case 'string':
			return value.type === 's' ? value : { type: 's', value: String(value.value) }
		default:
			return value
	}
}

/** @returns undefined for a value the node cannot take, such as text that is no number for an int */
export function toNativeValue(definition: NodeDefinition, arg: MetaArgument): NativeValue | undefined {
	const isToggle = arg.type === 'i' && arg.value === OSC_TOGGLE
	switch (definition.type) {
		case 'int': {
			if (isToggle) return { type: 'click' }
			const n = numberOf(arg)
			if (n === undefined) return undefined
			// Only the OSC int argument is offset by the minimum; the OSC text agrees with native.
			return { type: 'i', value: arg.type === 's' ? Math.round(n) : Math.round(n) + (definition.min ?? 0) }
		}
		case 'linf':
		case 'logf':
		case 'fdr':
		case 'fenum': {
			const n = numberOf(arg)
			return n === undefined ? undefined : { type: 'f', value: n }
		}
		case 'enum': {
			if (isToggle) return { type: 'click' }
			if (arg.type === 's') return { type: 's', value: arg.value }
			const index = numberOf(arg)
			const item = index === undefined ? undefined : itemAt(definition, index)
			return item === undefined ? undefined : { type: 's', value: item }
		}
		case 'string':
			return arg.type === 's' || arg.type === 'i' || arg.type === 'f'
				? { type: 's', value: String(arg.value) }
				: undefined
		default:
			return undefined
	}
}
