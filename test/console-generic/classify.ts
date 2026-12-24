import { loadSchema, type Definition } from '../../schema/definitions.ts'
import { loadNativeSchema } from '../../schema/native-definitions.ts'

export type Kind =
	'fader' | 'linear' | 'log' | 'int01' | 'int-min1' | 'int' | 'enum' | 'floatEnum' | 'string' | 'unknown'
export type Shape = 'number' | 'text' | 'toggle' | 'fade' | 'swap'

export const FLOAT_KINDS: readonly Kind[] = ['fader', 'linear', 'log']

const schema = loadSchema().definitions
const nativeSchema = loadNativeSchema()
const native = new Map(nativeSchema.definitions.map((d) => [d.path, d] as const))

/**
 * The model leaf and a model in which `path` exists, from the capture of the model blocks, such as
 * `/ch/40/eq/mdl = STD` for `/ch/40/eq/lf`; undefined when the path does not depend on a model.
 */
export function modelFor(path: string): { leaf: string; model: string } | undefined {
	const template = templateOf(path)
	for (const block of nativeSchema.models) {
		const blockTemplate = templateOf(block.block)
		if (!template.startsWith(`${blockTemplate}/`)) continue
		if (!block.slots.some((slot) => templateOf(slot.path) === template)) continue
		const depth = block.block.split('/').length
		return { leaf: `${path.split('/').slice(0, depth).join('/')}/mdl`, model: block.model }
	}
	return undefined
}

/** Whether the capture of `model` holds `path`; undefined when no capture of its block holds it at all. */
export function existsInModel(path: string, model: string): boolean | undefined {
	const template = templateOf(path)
	let anyModel = false
	for (const block of nativeSchema.models) {
		const blockTemplate = templateOf(block.block)
		if (!template.startsWith(`${blockTemplate}/`)) continue
		if (!block.slots.some((slot) => templateOf(slot.path) === template)) continue
		if (block.model === model) return true
		anyModel = true
	}
	return anyModel ? false : undefined
}

export function definitionOf(path: string): Definition | undefined {
	const own = schema.get(path)
	if (own) return own
	const n = native.get(path)
	if (!n) return undefined
	const nn = n as unknown as {
		type: string
		min?: number
		max?: number
		steps?: number
		maxLength?: number
		items?: { item: string }[]
		readOnly?: boolean
	}
	const type =
		nn.type === 'int'
			? 'integer'
			: nn.type === 'fdr'
				? 'fader'
				: nn.type === 'linf'
					? 'linear'
					: nn.type === 'logf'
						? 'log'
						: nn.type === 'fenum'
							? 'floatEnum'
							: nn.type
	return {
		path,
		type: type as Definition['type'],
		min: nn.min,
		max: nn.max,
		steps: nn.steps,
		maxLength: nn.maxLength,
		items: nn.items?.map((i) => i.item),
		readOnly: nn.readOnly,
	}
}

export function kindOf(path: string): Kind {
	const d = definitionOf(path)
	if (!d) return 'unknown'
	if (d.type === 'integer') {
		if (d.min === 0 && d.max === 1) return 'int01'
		if ((d.min ?? 0) >= 1) return 'int-min1'
		return 'int'
	}
	if (d.type === 'node') return 'unknown'
	return d.type
}

// Sends on Fader shows the strip index as text and takes it plus one as an integer, as the module notes; an OSC text
// set is read as the integer there.
const TEXT_ONE_LOWER = new Set(['/$ctl/$stat/sof'])

export function textSetIsInteger(path: string): boolean {
	return TEXT_ONE_LOWER.has(path)
}

/** Whether the text and the integer of the path's Get may disagree by one: colours, connections, selection, SOF. */
export function readsOffByOne(path: string): boolean {
	return kindOf(path) === 'int-min1' || TEXT_ONE_LOWER.has(path)
}

export function isTwin(path: string): boolean {
	return path.split('/').some((segment) => segment.startsWith('$'))
}

export function templateOf(path: string): string {
	return path.replace(/\/\d+(?=\/|$)/g, '/#')
}

export function familyOf(path: string): string {
	return path.split('/')[1] ?? ''
}

// A model or mode switch replaces the children of its node, which the module must read again.
export const SWAP_LEAF = /\/(mdl|mode|dlymode)$/

export function shapeOf(value: number | string, path = ''): Shape {
	if (value === -1) return 'toggle'
	if (typeof value === 'string' && SWAP_LEAF.test(path)) return 'swap'
	return typeof value === 'string' ? 'text' : 'number'
}

export function classKey(kind: Kind, shape: Shape, twin: boolean): string {
	return `${kind} ${shape}${twin ? ' $' : ''}`
}

/** A value of the path's kind for the mock state, so that actions that read before they set have something to start from. */
export function seedValue(kind: Kind, path: string): number | string | undefined {
	const d = definitionOf(path)
	switch (kind) {
		case 'fader':
			return -10
		case 'linear':
		case 'log':
			return d?.min !== undefined && d.max !== undefined ? (d.min + d.max) / 2 : 0
		case 'int01':
			return 0
		case 'int-min1':
		case 'int':
			return d?.min ?? 0
		case 'enum':
		case 'floatEnum':
			return d?.items?.[0] ?? undefined
		case 'string':
			return 'seed'
		default:
			return undefined
	}
}
