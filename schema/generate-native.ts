import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
	definitionLine,
	encodeDefinition,
	NATIVE_SCHEMA_PATH,
	type NativeDefinition,
	type NativeHeader,
} from './native-definitions.ts'

// The console and firmware are values of the show read, which the generator does not open.
const HEADER: NativeHeader = {
	format: 1,
	console: 'wing-compact',
	firmware: '3.1.1-0-g054c7f4b:release',
	captured: '2026-12-08',
}

interface CaptureRow extends Omit<NativeDefinition, 'parent' | 'longname' | 'items' | 'maxLength'> {
	parentId: number
	longname?: string
	items?: (({ item: string } | { value: number }) & { longitem: string })[]
	maxlen?: number
	raw: string
}

interface CaptureModel {
	blockPath: string
	model: string
	accepted: boolean
	slots: CaptureRow[]
}

const SHOW_DEPENDENT: Readonly<Record<string, Partial<NativeDefinition>>> = {
	'/$ctl/lib/$scenes': { items: [] },
	'/$ctl/lib/$actidx': { max: 0 },
}

function definitionOf(row: CaptureRow): NativeDefinition {
	const definition: NativeDefinition = {
		id: row.id >>> 0,
		parent: row.parentId >>> 0,
		index: row.index,
		name: row.name,
		path: row.path,
		type: row.type,
		longname: row.longname ?? '',
		...(row.unit !== undefined && { unit: row.unit }),
		...(row.min !== undefined && { min: row.min }),
		...(row.max !== undefined && { max: row.max }),
		...(row.steps !== undefined && { steps: row.steps }),
		...(row.items !== undefined && {
			items: row.items.map((entry) => ({ item: 'item' in entry ? entry.item : entry.value, longitem: entry.longitem })),
		}),
		...(row.maxlen !== undefined && { maxLength: row.maxlen }),
		readOnly: row.readOnly,
	}
	const neutral = SHOW_DEPENDENT[row.path]
	if (neutral) return { ...definition, ...neutral }
	if (encodeDefinition(definition).toString('hex') !== row.raw) {
		throw new Error(`${row.path}: fields do not encode to the raw record`)
	}
	return definition
}

const rows = <T>(text: string): T[] =>
	text
		.split('\n')
		.filter((line) => line.trim() !== '')
		.map((line) => JSON.parse(line) as T)

export function generateNativeSchema(definitionsJsonl: string, modelsJsonl: string): string {
	const lines = [JSON.stringify(HEADER)]
	for (const row of rows<CaptureRow>(definitionsJsonl)) {
		lines.push(JSON.stringify(definitionLine(definitionOf(row))))
	}
	for (const model of rows<CaptureModel>(modelsJsonl)) {
		if (!model.accepted) continue
		const slots = model.slots.map((row) => definitionLine(definitionOf(row)))
		lines.push(JSON.stringify({ block: model.blockPath, model: model.model, slots }))
	}
	return `${lines.join('\n')}\n`
}

function main(args: string[]): void {
	if (args.length !== 1) {
		console.error('Usage: node schema/generate-native.ts <capture folder>')
		process.exitCode = 2
		return
	}
	const [capture] = args
	const output = generateNativeSchema(
		readFileSync(join(capture, 'definitions.jsonl'), 'utf8'),
		readFileSync(join(capture, 'models.jsonl'), 'utf8'),
	)
	writeFileSync(NATIVE_SCHEMA_PATH, output)
	console.log(`Wrote ${NATIVE_SCHEMA_PATH}`)
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main(process.argv.slice(2))
