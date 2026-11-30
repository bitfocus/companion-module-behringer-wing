import { describe, expect, it } from 'vitest'
import { generateDefinitions } from '../generate.ts'

const TYPE_NIBBLE: Record<string, number> = {
	node: 0,
	'linear float': 1,
	'log float': 2,
	'fader level': 3,
	integer: 4,
	'string enum': 5,
	'float enum': 6,
	string: 7,
}

interface RsEntry {
	fullname: string
	type: string
	fake?: boolean
	readOnly?: boolean
}

// Only the flags word matters to the generator, so the rest of each record is padding.
function propmapRs(entries: RsEntry[]): string {
	const bytes: number[] = []
	for (const e of entries) {
		const name = Buffer.from(e.fullname, 'utf8')
		const flags = (TYPE_NIBBLE[e.type] << 4) | (e.readOnly ? 1 << 9 : 0)
		const def = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0x78, 0, flags >> 8, flags & 0xff]
		bytes.push(
			e.fake ? 1 : 0,
			name.length >> 8,
			name.length & 0xff,
			...name,
			def.length >> 8,
			def.length & 0xff,
			...def,
		)
	}
	const hex = bytes.map((b) => '\\x' + b.toString(16).toUpperCase().padStart(2, '0')).join('')
	return `use std::collections::HashMap;\n        let d = b"${hex}";\n        let mut i = 0;\n`
}

function jsonl(rows: object[]): string {
	return rows.map((r) => JSON.stringify(r)).join('\n') + '\n'
}

const HEADER = {
	libwingVersion: '1.0.6',
	libwingCommit: '36d713e360ea8c37f210e4bb5f3a9a161b65ba17',
	firmware: '3.0.5',
	console: 'Wing Compact',
}

function parse(text: string): { header: Record<string, unknown>; definitions: Record<string, unknown>[] } {
	return JSON.parse(text)
}

describe('generateDefinitions', () => {
	it('writes the header and keeps real paths in dump order, dropping model-variant rows', () => {
		const rows = [
			{ id: 1, name: 'ch', type: 'node', fullname: '/ch' },
			{ id: 2, name: 'fdr', longname: 'FADER', type: 'fader level', unit: 'dB', fullname: '/ch/1/fdr' },
			{ id: 3, name: 'GEQ', type: 'node', fullname: '/fx/1/GEQ' },
			{ id: 4, name: 'mute', type: 'integer', minint: 0, maxint: 1, fullname: '/ch/1/mute' },
		]
		const rs = propmapRs([
			{ fullname: '/ch', type: 'node' },
			{ fullname: '/ch/1/fdr', type: 'fader level' },
			{ fullname: '/fx/1/GEQ', type: 'node', fake: true },
			{ fullname: '/ch/1/mute', type: 'integer' },
		])

		const out = parse(generateDefinitions(jsonl(rows), rs, HEADER))

		expect(out.header).toEqual({ format: 1, source: 'libwing', ...HEADER })
		expect(out.definitions).toEqual([
			{ path: '/ch', type: 'node' },
			{ path: '/ch/1/fdr', type: 'fader', unit: 'dB' },
			{ path: '/ch/1/mute', type: 'integer', min: 0, max: 1 },
		])
	})

	it('takes the read-only flag from propmap.rs', () => {
		const rows = [
			{ name: '$fdr', type: 'linear float', minfloat: -144, maxfloat: 10, steps: 1541, fullname: '/ch/1/$fdr' },
			{ name: '$solo', type: 'integer', minint: 0, maxint: 1, fullname: '/ch/1/$solo' },
		]
		const rs = propmapRs([
			{ fullname: '/ch/1/$fdr', type: 'linear float', readOnly: true },
			{ fullname: '/ch/1/$solo', type: 'integer' },
		])

		const defs = parse(generateDefinitions(jsonl(rows), rs, HEADER)).definitions

		expect(defs[0]).toMatchObject({ path: '/ch/1/$fdr', readOnly: true })
		expect(defs[1]).not.toHaveProperty('readOnly')
	})

	it('writes floats as their shortest single-precision spelling', () => {
		const rows = [
			{
				type: 'log float',
				unit: 'Hz',
				minfloat: 20,
				maxfloat: Math.fround(2000.0001),
				steps: 641,
				fullname: '/cfg/mon/1/eq/lsf',
			},
			{
				type: 'float enum',
				items: [
					{ item: Math.fround(1.2), longitem: '1.2:1' },
					{ item: 2, longitem: '2:1' },
				],
				fullname: '/ch/1/gate/ratio',
			},
		]
		const rs = propmapRs([
			{ fullname: '/cfg/mon/1/eq/lsf', type: 'log float' },
			{ fullname: '/ch/1/gate/ratio', type: 'float enum' },
		])

		const defs = parse(generateDefinitions(jsonl(rows), rs, HEADER)).definitions

		expect(defs).toEqual([
			{ path: '/cfg/mon/1/eq/lsf', type: 'log', min: 20, max: 2000.0001, steps: 641, unit: 'Hz' },
			{ path: '/ch/1/gate/ratio', type: 'floatEnum', items: [1.2, 2], labels: ['1.2:1', '2:1'] },
		])
	})

	it('lists enum items, with long labels only where one differs from its item', () => {
		const rows = [
			{
				type: 'string enum',
				items: [{ item: 'LIVE', longitem: 'LIVE' }, { item: 'SIP', longitem: 'IN-PLACE' }, { item: 'X' }],
				fullname: '/cfg/solo/mode',
			},
			{ type: 'string enum', items: [{ item: '-' }, { item: 'OK' }], fullname: '/$stat/A/stat' },
			{ type: 'string enum', fullname: '/$ctl/lib/$scenes' },
			{ type: 'string', maxstringlen: 16, fullname: '/ch/1/name' },
		]
		const rs = propmapRs([
			{ fullname: '/cfg/solo/mode', type: 'string enum' },
			{ fullname: '/$stat/A/stat', type: 'string enum' },
			{ fullname: '/$ctl/lib/$scenes', type: 'string enum' },
			{ fullname: '/ch/1/name', type: 'string' },
		])

		const defs = parse(generateDefinitions(jsonl(rows), rs, HEADER)).definitions

		expect(defs).toEqual([
			{ path: '/cfg/solo/mode', type: 'enum', items: ['LIVE', 'SIP', 'X'], labels: ['LIVE', 'IN-PLACE', 'X'] },
			{ path: '/$stat/A/stat', type: 'enum', items: ['-', 'OK'] },
			{ path: '/$ctl/lib/$scenes', type: 'enum', items: [] },
			{ path: '/ch/1/name', type: 'string', maxLength: 16 },
		])
	})

	it('refuses input where the two files disagree', () => {
		const rows = [{ type: 'integer', minint: 0, maxint: 1, fullname: '/ch/1/mute' }]

		expect(() => generateDefinitions(jsonl(rows), propmapRs([]), HEADER)).toThrow(/ch\/1\/mute/)
		expect(() =>
			generateDefinitions(jsonl(rows), propmapRs([{ fullname: '/ch/1/mute', type: 'string' }]), HEADER),
		).toThrow(/ch\/1\/mute/)
	})
})
