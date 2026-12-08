import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { loadSchema, parseDefinitions } from '../definitions.ts'

const DEFINITIONS_PATH = join(import.meta.dirname, '..', 'wing-definitions.jsonl')

describe('the committed definitions file', () => {
	const schema = loadSchema()

	it('records its source in the header', () => {
		expect(schema.header).toEqual({
			format: 1,
			source: 'libwing',
			libwingVersion: '1.0.6',
			libwingCommit: '36d713e360ea8c37f210e4bb5f3a9a161b65ba17',
			firmware: '3.0.5',
			console: 'Wing Compact',
		})
	})

	it('lists each path once', () => {
		const raw = parseDefinitions(readFileSync(DEFINITIONS_PATH, 'utf8'))
		const paths = raw.definitions.map((d) => d.path)

		expect(new Set(paths).size).toBe(paths.length)
		expect(paths.length).toBe(32852)
	})

	it.each([
		['/ch/1/fdr', { type: 'fader', unit: 'dB' }],
		['/ch/40/mute', { type: 'integer', min: 0, max: 1 }],
		['/ch/1/send/1/on', { type: 'integer', min: 0, max: 1 }],
		['/ch/1/name', { type: 'string', maxLength: 16 }],
		['/cfg/solo/mode', { type: 'enum', items: ['LIVE', 'STUDIO', 'SIP'], labels: ['LIVE', 'STUDIO', 'IN-PLACE'] }],
		['/ch/1/pan', { type: 'linear', min: -100, max: 100, steps: 201 }],
		['/ch/1/$fdr', { type: 'fader', unit: 'dB', readOnly: true }],
		['/$ctl/lib', { type: 'node' }],
	])('defines %s', (path, expected) => {
		expect(schema.definitions.get(path)).toEqual({ path, ...expected })
	})

	it('keeps model-variant rows out', () => {
		expect(schema.definitions.has('/fx/1/GEQ')).toBe(false)
		expect(schema.definitions.has('/fx/1/mdl')).toBe(true)
	})
})

describe('the overlay', () => {
	function withOverlay(overlay: unknown): ReturnType<typeof loadSchema> {
		const dir = mkdtempSync(join(tmpdir(), 'wing-overlay-'))
		const overlayPath = join(dir, 'overlay.json')
		writeFileSync(overlayPath, JSON.stringify(overlay))
		return loadSchema({ overlayPath })
	}

	it('adds its paths, expanding {a..b} ranges, and keeps the source note', () => {
		const schema = withOverlay({
			definitions: [
				{
					path: '/bus/{1..2}/send/{3..4}/pan',
					type: 'linear',
					min: -100,
					max: 100,
					steps: 201,
					source: 'example',
				},
			],
		})

		for (const path of ['/bus/1/send/3/pan', '/bus/1/send/4/pan', '/bus/2/send/3/pan', '/bus/2/send/4/pan']) {
			expect(schema.definitions.get(path)).toEqual({
				path,
				type: 'linear',
				min: -100,
				max: 100,
				steps: 201,
				source: 'example',
			})
		}
		expect(schema.definitions.has('/bus/3/send/3/pan')).toBe(false)
	})

	it('rejects entries without a source note', () => {
		expect(() => withOverlay({ definitions: [{ path: '/cfg/clkrate', type: 'string', maxLength: 8 }] })).toThrow(
			/cfg\/clkrate/,
		)
	})

	it('rejects paths the dump already defines', () => {
		expect(() =>
			withOverlay({ definitions: [{ path: '/ch/1/fdr', type: 'fader', unit: 'dB', source: 'dup' }] }),
		).toThrow(/ch\/1\/fdr/)
	})

	it('clears readOnly on its writable paths, expanding {a..b} ranges, and leaves the rest of the definition', () => {
		const schema = withOverlay({
			definitions: [],
			writable: [{ path: '/ch/{1..2}/send/9/pan', source: 'example' }],
		})

		for (const path of ['/ch/1/send/9/pan', '/ch/2/send/9/pan']) {
			expect(schema.definitions.get(path)).toEqual({ path, type: 'linear', min: -100, max: 100, steps: 201 })
		}
		expect(schema.definitions.get('/ch/3/send/9/pan')).toMatchObject({ readOnly: true })
	})

	it('rejects writable entries without a source note', () => {
		expect(() => withOverlay({ definitions: [], writable: [{ path: '/ch/1/send/9/pan' }] })).toThrow(
			/ch\/1\/send\/9\/pan/,
		)
	})

	it('rejects writable paths the dump does not define', () => {
		expect(() =>
			withOverlay({ definitions: [], writable: [{ path: '/ch/41/send/9/pan', source: 'example' }] }),
		).toThrow(/ch\/41\/send\/9\/pan/)
	})

	it('replaces the range of its ranges paths, expanding {a..b} ranges, and leaves the rest of the definition', () => {
		const schema = withOverlay({
			definitions: [],
			ranges: [{ path: '/ch/{1..2}/send/MX1/plink', max: 2, source: 'example' }],
		})

		for (const path of ['/ch/1/send/MX1/plink', '/ch/2/send/MX1/plink']) {
			expect(schema.definitions.get(path)).toEqual({ path, type: 'integer', min: 0, max: 2 })
		}
		expect(schema.definitions.get('/ch/3/send/MX1/plink')).toMatchObject({ max: 1 })
	})

	it('rejects ranges entries without a source note', () => {
		expect(() => withOverlay({ definitions: [], ranges: [{ path: '/ch/1/send/1/plink', max: 2 }] })).toThrow(
			/ch\/1\/send\/1\/plink/,
		)
	})

	it('rejects ranges paths the dump does not define', () => {
		expect(() =>
			withOverlay({ definitions: [], ranges: [{ path: '/ch/41/send/1/plink', max: 2, source: 'example' }] }),
		).toThrow(/ch\/41\/send\/1\/plink/)
	})

	it('rejects ranges on paths without a range', () => {
		expect(() => withOverlay({ definitions: [], ranges: [{ path: '/ch/1/name', max: 2, source: 'example' }] })).toThrow(
			/ch\/1\/name/,
		)
	})

	it('lets every channel and aux send pan link take 2 and widens no other dump path but the active scene', () => {
		const dump = parseDefinitions(readFileSync(DEFINITIONS_PATH, 'utf8')).definitions
		const { definitions } = loadSchema()
		const widened = dump.filter((d) => definitions.get(d.path)?.max !== d.max).map((d) => d.path)

		expect(widened).toHaveLength((40 + 8) * (16 + 8) + 1)
		expect(widened.filter((path) => !/^\/(ch|aux)\/\d+\/send\/(MX)?\d+\/plink$/.test(path))).toEqual([
			'/$ctl/lib/$actidx',
		])
		expect(definitions.get('/aux/8/send/MX8/plink')).toEqual({
			path: '/aux/8/send/MX8/plink',
			type: 'integer',
			min: 0,
			max: 2,
		})
	})

	it('makes every channel and aux send pan writable and no other dump path', () => {
		const dump = parseDefinitions(readFileSync(DEFINITIONS_PATH, 'utf8')).definitions
		const { definitions } = loadSchema()
		const cleared = dump.filter((d) => d.readOnly && !definitions.get(d.path)?.readOnly).map((d) => d.path)

		expect(cleared).toHaveLength(117)
		expect(cleared.every((path) => /^\/(ch|aux)\/\d+\/send\/\d+\/pan$/.test(path))).toBe(true)
		expect(definitions.get('/bus/1/send/1/on')).toMatchObject({ readOnly: true })
	})

	it('adds only the main and matrix EQ bands, the FX delay times and the Custom Control MIDI children in the repo', () => {
		const schema = loadSchema()
		const overlaid = [...schema.definitions.values()].filter((definition) => definition.source !== undefined)
		// MIDI children: ch, cc, note, val on 16 layers x 4 bu and bd plus 9 Compact banks x 4 bu; ch, cc, val on 16 x 4 enc
		const customControl = (16 * 4 * 2 + 9 * 4) * 4 + 16 * 4 * 3
		expect(schema.definitions.size).toBe(32852 + 4 * 24 + 8 * 24 + 16 + customControl)
		expect(
			overlaid.every(
				(definition) =>
					/^\/(main|mtx)\/\d+\/eq\/[l1-6h][gfq]$/.test(definition.path) ||
					/^\/fx\/\d+\/time$/.test(definition.path) ||
					/^\/\$ctl\/user\/(\d+|U[1-4]|MM|D[1-4])\/[1-4]\/(bu|bd|enc)\/(ch|cc|note|val)$/.test(definition.path),
			),
		).toBe(true)
		expect(schema.definitions.get('/mtx/8/eq/hf')).toMatchObject({ type: 'log', min: 20, unit: 'Hz' })
		expect(schema.definitions.get('/fx/16/time')).toMatchObject({ type: 'linear', min: 1, max: 3000, unit: 'ms' })
	})

	it.each([
		['/$ctl/user/16/4/bd/ch', 1, 16],
		['/$ctl/user/1/1/bu/note', 0, 127],
		['/$ctl/user/U1/1/bu/val', 0, 127],
		['/$ctl/user/MM/4/bu/cc', 0, 127],
		['/$ctl/user/D4/1/bu/val', 0, 127],
		['/$ctl/user/3/2/enc/val', 0, 127],
	])('defines the Custom Control MIDI child %s as an integer %i..%i', (path, min, max) => {
		expect(loadSchema().definitions.get(path)).toMatchObject({ type: 'integer', min, max })
	})

	it('gives encoders no note and the Compact banks no bd or enc', () => {
		const { definitions } = loadSchema()
		expect(definitions.has('/$ctl/user/1/1/enc/note')).toBe(false)
		expect(definitions.has('/$ctl/user/U1/1/bd/val')).toBe(false)
		expect(definitions.has('/$ctl/user/MM/1/enc/val')).toBe(false)
	})
})
