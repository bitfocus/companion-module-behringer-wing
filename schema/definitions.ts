// Loads the WING parameter definitions plus the hand-kept overlay. Format: schema/README.md.

import { readFileSync } from 'node:fs'
import { join } from 'node:path'

export type DefinitionType = 'node' | 'linear' | 'log' | 'fader' | 'integer' | 'enum' | 'floatEnum' | 'string'

export interface Definition {
	path: string
	type: DefinitionType
	/** linear, log, integer */
	min?: number
	max?: number
	/** linear, log: number of positions from min to max inclusive, not a step size */
	steps?: number
	/** enum: names; floatEnum: values */
	items?: (string | number)[]
	/** enum, floatEnum: display names, parallel to items; absent when every label equals its item */
	labels?: string[]
	/** string */
	maxLength?: number
	unit?: string
	readOnly?: boolean
	/** overlay entries only: where the path was confirmed */
	source?: string
}

export interface SchemaHeader {
	format: number
	source: string
	libwingVersion: string
	libwingCommit: string
	firmware: string
	console: string
}

export interface Schema {
	header: SchemaHeader
	definitions: Map<string, Definition>
}

export interface LoadSchemaOptions {
	definitionsPath?: string
	overlayPath?: string
}

const SCHEMA_DIR = import.meta.dirname

function expandRanges(pattern: string): string[] {
	const match = /\{(\d+)\.\.(\d+)\}/.exec(pattern)
	if (!match) return [pattern]
	const head = pattern.slice(0, match.index)
	const tail = pattern.slice(match.index + match[0].length)
	const out: string[] = []
	for (let n = Number(match[1]); n <= Number(match[2]); n++) {
		out.push(...expandRanges(`${head}${n}${tail}`))
	}
	return out
}

/** Parses a definitions file: the header on the first line, then one definition per line. */
export function parseDefinitions(text: string): { header: SchemaHeader; definitions: Definition[] } {
	const [header, ...definitions] = text
		.split('\n')
		.filter((line) => line !== '')
		.map((line) => JSON.parse(line) as unknown)
	return { header: header as SchemaHeader, definitions: definitions as Definition[] }
}

export function loadSchema(options: LoadSchemaOptions = {}): Schema {
	const definitionsPath = options.definitionsPath ?? join(SCHEMA_DIR, 'wing-definitions.jsonl')
	const overlayPath = options.overlayPath ?? join(SCHEMA_DIR, 'overlay.json')
	const file = parseDefinitions(readFileSync(definitionsPath, 'utf8'))
	const overlay = JSON.parse(readFileSync(overlayPath, 'utf8')) as {
		definitions: Definition[]
		writable?: { path: string; source?: string }[]
		ranges?: { path: string; min?: number; max?: number; source?: string }[]
	}

	const definitions = new Map<string, Definition>()
	for (const def of file.definitions) definitions.set(def.path, def)

	for (const entry of overlay.definitions) {
		if (!entry.source) throw new Error(`overlay ${entry.path}: missing source note`)
		for (const path of expandRanges(entry.path)) {
			if (definitions.has(path)) throw new Error(`overlay ${path}: already defined`)
			definitions.set(path, { ...entry, path })
		}
	}

	for (const entry of overlay.writable ?? []) {
		if (!entry.source) throw new Error(`overlay writable ${entry.path}: missing source note`)
		for (const path of expandRanges(entry.path)) {
			const def = definitions.get(path)
			if (!def) throw new Error(`overlay writable ${path}: not defined`)
			const { readOnly: _readOnly, ...writable } = def
			definitions.set(path, writable)
		}
	}

	for (const entry of overlay.ranges ?? []) {
		if (!entry.source) throw new Error(`overlay ranges ${entry.path}: missing source note`)
		for (const path of expandRanges(entry.path)) {
			const def = definitions.get(path)
			if (!def) throw new Error(`overlay ranges ${path}: not defined`)
			if (def.min === undefined || def.max === undefined) throw new Error(`overlay ranges ${path}: has no range`)
			definitions.set(path, { ...def, min: entry.min ?? def.min, max: entry.max ?? def.max })
		}
	}
	return { header: file.header, definitions }
}
