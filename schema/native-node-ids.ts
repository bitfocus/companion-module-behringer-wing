// Writes src/native/node-ids.ts from libwing's propmap.jsonl.
// Usage: node schema/native-node-ids.ts <crate>/propmap.jsonl
// See schema/README.md for how to get the crate.

import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const STRIP_COUNTS = { ch: 40, aux: 8, bus: 16, main: 4, mtx: 8, dca: 16 } as const

export const TRIAL_PATHS: readonly string[] = Object.entries(STRIP_COUNTS).flatMap(([kind, count]) =>
	Array.from({ length: count }, (_, i) => {
		const strip = `/${kind}/${i + 1}`
		const plain = [`${strip}/mute`, `${strip}/fdr`]
		return kind === 'dca' ? plain : [...plain, `${strip}/$mute`, `${strip}/$fdr`]
	}).flat(),
)

export const PROBE_PATH = '/$ctl/$stat/selidx'

export function nodeIdsSource(propmap: string, libwingVersion: string): string {
	const ids = new Map<string, number>()
	for (const line of propmap.split('\n')) {
		if (!line.trim()) continue
		const row = JSON.parse(line) as { id: number; fullname: string }
		ids.set(row.fullname, row.id)
	}
	const idOf = (path: string): number => {
		const id = ids.get(path)
		if (id === undefined) throw new Error(`propmap.jsonl has no ${path}`)
		return id
	}
	return [
		`// Node ids of the native protocol trial, from propmap.jsonl in libwing ${libwingVersion}`,
		'// (https://github.com/dannyfiresnake/libwing, Apache License 2.0) by dannyfiresnake.',
		'// Written by schema/native-node-ids.ts; do not edit by hand.',
		'',
		'export const NATIVE_NODE_IDS: ReadonlyMap<string, number> = new Map([',
		...TRIAL_PATHS.map((path) => `\t['${path}', ${idOf(path)}],`),
		'])',
		'',
		`export const NATIVE_PROBE = { path: '${PROBE_PATH}', id: ${idOf(PROBE_PATH)} } as const`,
		'',
	].join('\n')
}

function main(args: string[]): void {
	if (args.length !== 1) {
		console.error('Usage: node schema/native-node-ids.ts <crate>/propmap.jsonl')
		process.exitCode = 2
		return
	}
	const [jsonlPath] = args
	const cargo = readFileSync(join(dirname(jsonlPath), 'Cargo.toml'), 'utf8')
	const version = /^version\s*=\s*"([^"]+)"/m.exec(cargo)?.[1]
	if (!version) throw new Error(`${dirname(jsonlPath)}: crate version not found`)
	const outPath = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'native', 'node-ids.ts')
	writeFileSync(outPath, nodeIdsSource(readFileSync(jsonlPath, 'utf8'), version))
	console.log(`Wrote ${outPath}`)
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main(process.argv.slice(2))
