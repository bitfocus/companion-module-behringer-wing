import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { loadSchema } from '../definitions.ts'

const DEFINITIONS_PATH = join(import.meta.dirname, '..', 'wing-definitions.json')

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
		const raw = JSON.parse(readFileSync(DEFINITIONS_PATH, 'utf8')) as { definitions: { path: string }[] }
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

	it('adds only the main and matrix EQ bands and the FX delay times in the repo', () => {
		const schema = loadSchema()
		const overlaid = [...schema.definitions.values()].filter((definition) => definition.source !== undefined)
		expect(schema.definitions.size).toBe(32852 + 4 * 24 + 8 * 24 + 16)
		expect(
			overlaid.every(
				(definition) =>
					/^\/(main|mtx)\/\d+\/eq\/[l1-6h][gfq]$/.test(definition.path) || /^\/fx\/\d+\/time$/.test(definition.path),
			),
		).toBe(true)
		expect(schema.definitions.get('/mtx/8/eq/hf')).toMatchObject({ type: 'log', min: 20, unit: 'Hz' })
		expect(schema.definitions.get('/fx/16/time')).toMatchObject({ type: 'linear', min: 1, max: 3000, unit: 'ms' })
	})
})
