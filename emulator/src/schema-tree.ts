import { loadSchema, type Definition as SchemaDefinition, type LoadSchemaOptions } from '../../schema/definitions.ts'
import { treeFromRecord, type Definition, type NodeEntry, type Tree } from './tree.ts'

/** The dump gives faders no range; the console reports -oo as -144 dB and tops out at +10 dB. */
export const FADER_MIN = -144
export const FADER_MAX = 10

/** Params whose Get reports one less than their Set takes. `chsetuptab` is a guess awaiting the console probe. */
const READ_OFFSET_PATHS = new Set(['/$ctl/$stat/selidx', '/$ctl/$stat/chsetuptab'])

let cached: Tree | undefined

/** The full WING tree from the schema definitions plus the overlay. The default files load once per process. */
export function loadTree(options?: LoadSchemaOptions): Tree {
	if (options) return build(options)
	cached ??= build()
	return cached
}

function build(options?: LoadSchemaOptions): Tree {
	const record: Record<string, Definition | NodeEntry> = {}
	for (const [path, definition] of loadSchema(options).definitions) {
		const converted = convert(definition)
		if (converted.type === 'int' && READ_OFFSET_PATHS.has(path)) converted.readOffset = -1
		record[path] = converted
	}
	return treeFromRecord(record)
}

function convert(source: SchemaDefinition): Definition | NodeEntry {
	const flags = {
		...(source.unit !== undefined && { unit: source.unit }),
		...(source.readOnly && { readOnly: true as const }),
	}
	switch (source.type) {
		case 'node':
			return { type: 'node' }
		case 'fader':
			return { type: 'float', min: FADER_MIN, max: FADER_MAX, scale: 'fader', ...flags }
		case 'linear':
		case 'log':
			return {
				type: 'float',
				min: source.min ?? 0,
				max: source.max ?? 0,
				...(source.steps !== undefined && { steps: source.steps }),
				...(source.type === 'log' && { scale: 'log' as const }),
				...flags,
			}
		case 'integer':
			return { type: 'int', min: source.min ?? 0, max: source.max ?? 0, ...flags }
		case 'enum':
		case 'floatEnum':
			// An enum without items is a name list the console fills at runtime; WRP types `$scenes` as a string.
			if (!source.items?.length) return { type: 'string', list: true, ...flags }
			return { type: 'enum', items: (source.items ?? []).map(String), ...flags }
		case 'string':
			return {
				type: 'string',
				...(source.maxLength !== undefined && { maxLength: source.maxLength }),
				...flags,
			}
	}
}
