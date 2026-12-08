import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { hex, NODE_TYPES, READ_ONLY_FLAG, UNITS, type NodeDefinition } from '../src/native/node-definition.ts'

export interface NativeDefinition extends NodeDefinition {
	path: string
}

export interface NativeHeader {
	format: number
	console: string
	firmware: string
	captured: string
}

export interface NativeModel {
	block: string
	model: string
	/** Every child of the block under this model, as the console listed them. */
	slots: NativeDefinition[]
}

export interface NativeSchema {
	header: NativeHeader
	definitions: NativeDefinition[]
	models: NativeModel[]
}

/** The record after its `0xdf len.w` header: `parent.l id.l index.w name longname flags.w <type data>`. */
export function encodeDefinition(definition: NativeDefinition): Buffer {
	const head = Buffer.alloc(10)
	head.writeUInt32BE(definition.parent >>> 0, 0)
	head.writeUInt32BE(definition.id >>> 0, 4)
	head.writeUInt16BE(definition.index, 8)
	const unit = definition.unit === undefined ? 0 : UNITS.indexOf(definition.unit)
	if (unit < 0) throw new Error(`${definition.path}: unknown unit ${definition.unit}`)
	const flags = unit | (NODE_TYPES.indexOf(definition.type) << 4) | (definition.readOnly ? READ_ONLY_FLAG : 0)
	return Buffer.concat([
		head,
		shortString(definition.name),
		shortString(definition.longname),
		word(flags),
		typeData(definition),
	])
}

function typeData(definition: NativeDefinition): Buffer {
	switch (definition.type) {
		case 'linf':
		case 'logf': {
			const data = Buffer.alloc(12)
			data.writeFloatBE(definition.min ?? 0, 0)
			data.writeFloatBE(definition.max ?? 0, 4)
			data.writeInt32BE(definition.steps ?? 0, 8)
			return data
		}
		case 'int': {
			const data = Buffer.alloc(8)
			data.writeInt32BE(definition.min ?? 0, 0)
			data.writeInt32BE(definition.max ?? 0, 4)
			return data
		}
		case 'string':
			return word(definition.maxLength ?? 0)
		case 'enum':
		case 'fenum': {
			const items = definition.items ?? []
			return Buffer.concat([
				word(items.length),
				...items.flatMap(({ item, longitem }) => {
					const label = shortString(longitem)
					if (typeof item === 'string') return [shortString(item), label]
					const value = Buffer.alloc(4)
					value.writeFloatBE(item, 0)
					return [value, label]
				}),
			])
		}
		case 'node':
		case 'fdr':
			return Buffer.alloc(0)
	}
}

function shortString(text: string): Buffer {
	const bytes = Buffer.from(text, 'utf8')
	return Buffer.concat([Buffer.of(bytes.length), bytes])
}

function word(n: number): Buffer {
	const data = Buffer.alloc(2)
	data.writeUInt16BE(n, 0)
	return data
}

interface DefinitionLine extends Omit<NativeDefinition, 'id' | 'parent' | 'longname' | 'readOnly'> {
	id: string
	parent: string
	longname?: string
	readOnly?: true
}

export function definitionLine(definition: NativeDefinition): DefinitionLine {
	const { id, parent, index, name, path, type, longname, unit, min, max, steps, items, maxLength, readOnly } =
		definition
	return {
		id: hex(id),
		parent: hex(parent),
		index,
		name,
		path,
		type,
		...(longname !== '' && { longname }),
		...(unit !== undefined && { unit }),
		...(min !== undefined && { min }),
		...(max !== undefined && { max }),
		...(steps !== undefined && { steps }),
		...(items !== undefined && { items }),
		...(maxLength !== undefined && { maxLength }),
		...(readOnly && { readOnly }),
	}
}

function fromLine(line: DefinitionLine): NativeDefinition {
	return {
		...line,
		id: parseInt(line.id, 16),
		parent: parseInt(line.parent, 16),
		longname: line.longname ?? '',
		readOnly: line.readOnly === true,
	}
}

export function parseNativeSchema(text: string): NativeSchema {
	const [header, ...rows] = text
		.split('\n')
		.filter((line) => line !== '')
		.map((line) => JSON.parse(line) as Record<string, unknown>)
	const definitions: NativeDefinition[] = []
	const models: NativeModel[] = []
	for (const row of rows) {
		if ('model' in row) {
			const { block, model, slots } = row as { block: string; model: string; slots: DefinitionLine[] }
			models.push({ block, model, slots: slots.map(fromLine) })
		} else {
			definitions.push(fromLine(row as unknown as DefinitionLine))
		}
	}
	return { header: header as unknown as NativeHeader, definitions, models }
}

export const NATIVE_SCHEMA_PATH = join(import.meta.dirname, 'wing-native-3.1.1.jsonl')

export function loadNativeSchema(path = NATIVE_SCHEMA_PATH): NativeSchema {
	return parseNativeSchema(readFileSync(path, 'utf8'))
}
