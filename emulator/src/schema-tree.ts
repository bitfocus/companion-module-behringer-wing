import { loadSchema, type Definition as SchemaDefinition, type LoadSchemaOptions } from '../../schema/definitions.ts'
import { treeFromRecord, type Definition, type NodeEntry, type Tree } from './tree.ts'

/** The dump gives faders no range; the console reports -oo as -144 dB and tops out at +10 dB. */
export const FADER_MIN = -144
export const FADER_MAX = 10
/** A fader set at or below this level drops to -oo. */
export const FADER_FLOOR = -90

/**
 * The Get int of a param that counts from above 0 counts from 0, while its Set and its ascii text keep the value, as a
 * WING Compact on FW 3.1.1 showed: a Set of colour `,i 9` reads back "9" with int 8, and of `/ch/40/in/conn/in` `,i 5`
 * "5" with int 4. Events are taken to carry the same int.
 */
function readOffset(min: number | undefined): number | undefined {
	return min !== undefined && min > 0 ? -min : undefined
}

/** Params whose int differs from the ascii text, which is what the definitions' range is in: a sends-on-fader int 0 shows "-1". */
function displayOffset(path: string): number | undefined {
	return path === '/$ctl/$stat/sof' ? -1 : undefined
}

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
		if (converted.type === 'int') {
			const shift = readOffset(definition.min)
			if (shift !== undefined) converted.readOffset = shift
			const offset = displayOffset(path)
			if (offset !== undefined) {
				converted.displayOffset = offset
				converted.min -= offset
				converted.max -= offset
			}
		}
		record[path] = converted
	}
	return treeFromRecord(record)
}

/**
 * The definitions give 960 for the EQ frequencies, but a WING Compact on FW 3.1.1 reports their raw value in 960ths,
 * so they have 961 positions.
 */
function positions(source: SchemaDefinition): number | undefined {
	return source.unit === 'Hz' && source.type === 'log' && source.steps === 960 ? 961 : source.steps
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
				...(source.steps !== undefined && { steps: positions(source) }),
				...(source.type === 'log' && { scale: 'log' as const }),
				...flags,
			}
		case 'integer':
			return { type: 'int', min: source.min ?? 0, max: source.max ?? 0, ...flags }
		case 'enum':
		case 'floatEnum':
			// An enum without items is a name list the console fills at runtime; the console reports `$scenes` as a string.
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
