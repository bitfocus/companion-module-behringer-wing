// Writes schema/wing-definitions.json from a local copy of the libwing crate.
// Usage: node schema/generate.ts <crate>/propmap.jsonl <crate>/src/propmap.rs
// See schema/README.md for how to get the crate and for the output format.

import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

export interface GeneratorHeader {
	libwingVersion: string
	libwingCommit: string
	firmware: string
	console: string
}

interface PropmapRow {
	fullname: string
	type: string
	unit?: string
	minint?: number
	maxint?: number
	minfloat?: number
	maxfloat?: number
	steps?: number
	maxstringlen?: number
	items?: { item: string | number; longitem?: string }[]
}

interface RsEntry {
	fake: boolean
	type: string
	readOnly: boolean
}

const TYPE_BY_NIBBLE = [
	'node',
	'linear float',
	'log float',
	'fader level',
	'integer',
	'string enum',
	'float enum',
	'string',
]

const TYPE_NAMES: Record<string, string> = {
	node: 'node',
	'linear float': 'linear',
	'log float': 'log',
	'fader level': 'fader',
	integer: 'integer',
	'string enum': 'enum',
	'float enum': 'floatEnum',
	string: 'string',
}

// propmap.rs is the only source of the read-only bit and of the flag marking model-variant rows.
function parsePropmapRs(text: string): Map<string, RsEntry> {
	const match = /let d = b"((?:\\x[0-9A-Fa-f]{2})*)";/.exec(text)
	if (!match) throw new Error('propmap.rs: byte string `let d = b"..."` not found')
	const d = Buffer.from(match[1].replaceAll('\\x', ''), 'hex')
	const entries = new Map<string, RsEntry>()
	let i = 0
	while (i < d.length) {
		const fake = d[i] !== 0
		const nameLength = d.readUInt16BE(i + 1)
		const name = d.toString('utf8', i + 3, i + 3 + nameLength)
		i += 3 + nameLength
		const defLength = d.readUInt16BE(i)
		const def = d.subarray(i + 2, i + 2 + defLength)
		i += 2 + defLength
		let j = 10
		j += 1 + def[j]
		j += 1 + def[j]
		const flags = def.readUInt16BE(j)
		entries.set(name, {
			fake,
			type: TYPE_BY_NIBBLE[(flags >> 4) & 0x0f] ?? 'node',
			readOnly: ((flags >> 9) & 1) === 1,
		})
	}
	return entries
}

// The dump widens f32 values to f64; the shortest f32 spelling keeps the file readable.
function f32(value: number): number {
	const target = Math.fround(value)
	for (let precision = 1; precision < 10; precision++) {
		const candidate = Number(value.toPrecision(precision))
		if (Math.fround(candidate) === target) return candidate
	}
	return value
}

function definitionFor(row: PropmapRow, rs: RsEntry): Record<string, unknown> {
	const def: Record<string, unknown> = { path: row.fullname, type: TYPE_NAMES[row.type] }
	switch (row.type) {
		case 'integer':
			def.min = row.minint
			def.max = row.maxint
			break
		case 'linear float':
		case 'log float':
			def.min = f32(row.minfloat ?? 0)
			def.max = f32(row.maxfloat ?? 0)
			def.steps = row.steps
			break
		case 'string':
			def.maxLength = row.maxstringlen
			break
		case 'string enum':
		case 'float enum': {
			const items = row.items ?? []
			def.items = items.map((it) => (typeof it.item === 'number' ? f32(it.item) : it.item))
			const labels = items.map((it) => it.longitem ?? String(it.item))
			if (labels.some((label, n) => label !== String(items[n].item))) def.labels = labels
			break
		}
	}
	if (row.unit !== undefined) def.unit = row.unit
	if (rs.readOnly) def.readOnly = true
	return def
}

export function generateDefinitions(propmapJsonl: string, propmapRs: string, header: GeneratorHeader): string {
	const rsEntries = parsePropmapRs(propmapRs)
	const lines: string[] = []
	for (const line of propmapJsonl.split('\n')) {
		if (line.trim() === '') continue
		const row = JSON.parse(line) as PropmapRow
		const rs = rsEntries.get(row.fullname)
		if (!rs) throw new Error(`${row.fullname}: missing from propmap.rs`)
		if (rs.type !== row.type) throw new Error(`${row.fullname}: type ${row.type} in jsonl, ${rs.type} in propmap.rs`)
		if (TYPE_NAMES[row.type] === undefined) throw new Error(`${row.fullname}: unknown type ${row.type}`)
		if (rs.fake) continue
		lines.push(JSON.stringify(definitionFor(row, rs)))
	}
	const fullHeader = { format: 1, source: 'libwing', ...header }
	return `{\n"header": ${JSON.stringify(fullHeader)},\n"definitions": [\n${lines.join(',\n')}\n]\n}\n`
}

function readCrateHeader(crateRoot: string): GeneratorHeader {
	const cargo = readFileSync(join(crateRoot, 'Cargo.toml'), 'utf8')
	const vcs = JSON.parse(readFileSync(join(crateRoot, '.cargo_vcs_info.json'), 'utf8')) as { git?: { sha1?: string } }
	const readme = readFileSync(join(crateRoot, 'README.md'), 'utf8')
	const version = /^version\s*=\s*"([^"]+)"/m.exec(cargo)?.[1]
	const commit = vcs.git?.sha1
	const dump = /generated from an? (.+?) running (\S+) firmware/.exec(readme)
	if (!version || !commit || !dump)
		throw new Error(`${crateRoot}: crate version, VCS commit or dumped firmware not found`)
	return { libwingVersion: version, libwingCommit: commit, firmware: dump[2], console: dump[1] }
}

function main(args: string[]): void {
	if (args.length !== 2) {
		console.error('Usage: node schema/generate.ts <crate>/propmap.jsonl <crate>/src/propmap.rs')
		process.exitCode = 2
		return
	}
	const [jsonlPath, rsPath] = args
	const header = readCrateHeader(dirname(jsonlPath))
	const output = generateDefinitions(readFileSync(jsonlPath, 'utf8'), readFileSync(rsPath, 'utf8'), header)
	const outPath = join(dirname(fileURLToPath(import.meta.url)), 'wing-definitions.json')
	writeFileSync(outPath, output)
	console.log(`Wrote ${outPath}`)
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main(process.argv.slice(2))
