import { loadNativeSchema, type NativeDefinition, type NativeSchema } from '../../schema/native-definitions.ts'
import { FADER_MAX, FADER_MIN } from './schema-tree.ts'
import type { Definition, Value } from './tree.ts'

/**
 * The tree a native client walks: the captured FW 3.1.1 definitions and ids, with the slots of each block's current
 * model in place of the slots loaded at capture time.
 */
export interface NativeTree {
	/** The root is `/`; undefined for a leaf or an unknown path. */
	children(path: string): NativeDefinition[] | undefined
	/** Undefined for the root and for a path the current models do not show. */
	lookup(path: string): NativeDefinition | undefined
	/** A path outside the capture gets a stable id of its own. */
	idOf(path: string): number
	pathOf(id: number): string | undefined
	/** Empty unless the path is the `mdl` of a block with model slots. */
	modelBurst(mdlPath: string): NativeDefinition[]
}

// Their model lists equal /ch/40/dyn's, so the capture did not sample them; their slots are assumed equal too.
const SAMPLED_AS: Readonly<Record<string, string>> = { 'bus.dyn': 'ch.dyn', 'main.dyn': 'ch.dyn', 'mtx.dyn': 'ch.dyn' }
const INPUT_SET = /^\/(?:ch|aux)\/\d+\/in\/set$/
// The capture lacks them on inputs that were OFF then; a WING Compact hid them with grp OFF, not with A or USB.
const HEADAMP = /^(\/(?:ch|aux)\/\d+)\/in\/set\/\$(?:g|vph)$/
const USER_BUTTON = /^\/\$ctl\/user\/[^/]+\/\d+\/bu$/
export const SCENES_PATH = '/$ctl/lib/$scenes'

export const sceneNames = (list: Value | undefined): string[] =>
	String(list ?? '')
		.split(',')
		.map((name) => name.trim())
		.filter((name) => name !== '')

function blockKind(path: string): string {
	if (USER_BUTTON.test(path)) return 'ctl.user.bu'
	const kind = path
		.split('/')
		.filter((segment) => segment !== '' && !/^\d+$/.test(segment))
		.join('.')
	return SAMPLED_AS[kind] ?? kind
}

interface Block {
	kind: string
	selector: string
	id: number
	slotIds: Map<number, number>
}

const parentOf = (path: string): string => path.slice(0, path.lastIndexOf('/')) || '/'

let cached: NativeSchema | undefined

/**
 * `valueOf` reads the current value of a block's `mdl`, a button's `mode`, an input's `grp` or the scene list, given its
 * captured definition.
 */
export function createNativeTree(
	valueOf: (path: string, definition: NativeDefinition) => Value | undefined,
	schema: NativeSchema = (cached ??= loadNativeSchema()),
): NativeTree {
	const byPath = new Map<string, NativeDefinition>()
	const byId = new Map<number, string>([[0, '/']])
	const childPaths = new Map<string, string[]>([['/', []]])
	for (const definition of schema.definitions) {
		byPath.set(definition.path, definition)
		byId.set(definition.id, definition.path)
		const parent = parentOf(definition.path)
		const siblings = childPaths.get(parent) ?? []
		siblings.push(definition.path)
		childPaths.set(parent, siblings)
	}

	const models = new Map<string, Map<string, NativeDefinition[]>>()
	for (const { block, model, slots } of schema.models) {
		const kind = blockKind(block)
		const byModel = models.get(kind) ?? new Map<string, NativeDefinition[]>()
		if (!byModel.has(model)) byModel.set(model, slots)
		models.set(kind, byModel)
	}

	const taken = new Set<number>(byId.keys())
	for (const { slots } of schema.models) for (const slot of slots) taken.add(slot.id)
	const syntheticIds = new Map<string, number>()
	const syntheticPaths = new Map<number, string>()
	const synthetic = (key: string): number => {
		const known = syntheticIds.get(key)
		if (known !== undefined) return known
		let id = fnv1a(key)
		while (taken.has(id)) id = (id + 1) >>> 0
		taken.add(id)
		syntheticIds.set(key, id)
		syntheticPaths.set(id, key)
		return id
	}

	const headampTemplates = new Map<string, Map<string, NativeDefinition>>()
	for (const definition of schema.definitions) {
		if (!HEADAMP.test(definition.path)) continue
		const kind = definition.path.split('/')[1]
		const byName = headampTemplates.get(kind) ?? new Map<string, NativeDefinition>()
		if (!byName.has(definition.name)) byName.set(definition.name, definition)
		headampTemplates.set(kind, byName)
	}
	for (const definition of schema.definitions) {
		if (!INPUT_SET.test(definition.path) || byPath.has(`${definition.path}/$g`)) continue
		const siblings = childPaths.get(definition.path) ?? []
		const added = [...(headampTemplates.get(definition.path.split('/')[1])?.values() ?? [])].map((template) => {
			const path = `${definition.path}/${template.name}`
			const id = synthetic(path)
			byPath.set(path, { ...template, path, id, parent: definition.id })
			return path
		})
		siblings.splice(siblings.indexOf(`${definition.path}/bal`) + 1, 0, ...added)
	}
	const hidden = (path: string): boolean => {
		const match = HEADAMP.exec(path)
		if (!match) return false
		const grp = `${match[1]}/in/conn/grp`
		return valueOf(grp, byPath.get(grp)!) === 'OFF'
	}

	const blocks = new Map<string, Block>()
	const slotOwner = new Map<number, { block: string; index: number }>()
	for (const definition of schema.definitions) {
		if (definition.type !== 'node') continue
		const kind = blockKind(definition.path)
		const selector = kind === 'ctl.user.bu' ? 'mode' : 'mdl'
		if (!models.has(kind) || !byPath.has(`${definition.path}/${selector}`)) continue
		const slots = [
			...(childPaths.get(definition.path) ?? []).map((path) => byPath.get(path)),
			...schema.models.filter((row) => row.block === definition.path).flatMap((row) => row.slots),
		]
		const slotIds = new Map<number, number>()
		for (const slot of slots) {
			if (!slot || slot.index === 0) continue
			slotIds.set(slot.index, slot.id)
			slotOwner.set(slot.id, { block: definition.path, index: slot.index })
		}
		blocks.set(definition.path, { kind, selector, id: definition.id, slotIds })
	}

	const slotId = (path: string, block: Block, index: number): number => {
		let id = block.slotIds.get(index)
		if (id === undefined) {
			id = synthetic(`${path}#${index}`)
			block.slotIds.set(index, id)
			slotOwner.set(id, { block: path, index })
		}
		return id
	}

	const currentSlots = (path: string): NativeDefinition[] | undefined => {
		const block = blocks.get(path)
		if (!block) return undefined
		const selectorPath = `${path}/${block.selector}`
		const rows = models.get(block.kind)?.get(String(valueOf(selectorPath, byPath.get(selectorPath)!)))
		return rows?.map((row) => {
			const slotPath = `${path}/${row.name}`
			const id = row.index === 0 ? (byPath.get(slotPath)?.id ?? synthetic(slotPath)) : slotId(path, block, row.index)
			return { ...row, path: slotPath, id, parent: block.id }
		})
	}

	const captured = (path: string): NativeDefinition | undefined => {
		const definition = byPath.get(path)
		if (path !== SCENES_PATH || !definition) return definition
		const items = sceneNames(valueOf(path, definition)).map((item) => ({ item, longitem: 'SNAP' }))
		return { ...definition, items }
	}

	const children = (path: string): NativeDefinition[] | undefined =>
		currentSlots(path) ??
		childPaths
			.get(path)
			?.filter((child) => !hidden(child))
			.map((child) => captured(child)!)

	const lookup = (path: string): NativeDefinition | undefined => {
		if (hidden(path)) return undefined
		const slots = currentSlots(parentOf(path))
		return slots ? slots.find((slot) => slot.path === path) : captured(path)
	}

	const modelBurst = (mdlPath: string): NativeDefinition[] => {
		if (!mdlPath.endsWith('/mdl')) return []
		const slots = (currentSlots(parentOf(mdlPath)) ?? []).filter((slot) => slot.index > 0)
		return [...slots.filter(carriesFloat), ...slots.filter((slot) => !carriesFloat(slot))]
	}

	return {
		children,
		lookup,
		modelBurst,
		idOf: (path) => (path === '/' ? 0 : (lookup(path)?.id ?? synthetic(path))),
		pathOf: (id) => {
			const owner = slotOwner.get(id)
			if (owner) return children(owner.block)?.find((slot) => slot.id === id)?.path
			return byId.get(id) ?? syntheticPaths.get(id)
		},
	}
}

// A WING Compact sent a COMP burst as thr, ratio, att, hld, rel, then knee, det, env, auto: float slots first.
const carriesFloat = (definition: NativeDefinition): boolean =>
	['linf', 'logf', 'fdr', 'fenum'].includes(definition.type)

function fnv1a(text: string): number {
	let hash = 0x811c9dc5
	for (const byte of Buffer.from(text, 'utf8')) {
		hash ^= byte
		hash = Math.imul(hash, 0x01000193) >>> 0
	}
	return hash
}

export function valueDefinition(definition: NativeDefinition): Definition | undefined {
	const flags = {
		...(definition.unit !== undefined && { unit: definition.unit }),
		...(definition.readOnly && { readOnly: true as const }),
	}
	const min = definition.min ?? 0
	const max = definition.max ?? 0
	switch (definition.type) {
		case 'node':
			return undefined
		case 'fdr':
			return { type: 'float', min: FADER_MIN, max: FADER_MAX, scale: 'fader', ...flags }
		case 'linf':
		case 'logf':
			return {
				type: 'float',
				min,
				max,
				...(definition.steps !== undefined && { steps: definition.steps }),
				...(definition.type === 'logf' && { scale: 'log' as const }),
				...flags,
			}
		case 'int':
			return { type: 'int', min, max, ...flags }
		case 'enum':
		case 'fenum':
			return {
				type: 'enum',
				items: (definition.items ?? []).map(({ item }) => (typeof item === 'string' ? item : String(f32(item)))),
				...flags,
			}
		case 'string':
			return {
				type: 'string',
				...(definition.maxLength !== undefined && { maxLength: definition.maxLength }),
				...flags,
			}
	}
}

export function definitionDefault(definition: Definition): Value {
	switch (definition.type) {
		case 'float':
		case 'int':
			return definition.min
		case 'enum':
			return definition.items[0] ?? ''
		case 'string':
			return ''
	}
}

// The capture widens float32 values to double; the shortest spelling that reads back the same is the console's.
function f32(value: number): number {
	const target = Math.fround(value)
	for (let precision = 1; precision < 10; precision++) {
		const candidate = Number(value.toPrecision(precision))
		if (Math.fround(candidate) === target) return candidate
	}
	return value
}
