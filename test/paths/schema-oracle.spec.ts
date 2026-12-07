import { describe, expect, it } from 'vitest'
// Lives outside src/ because the module's tsconfig keeps schema/ out of its rootDir
import { loadSchema } from '../../schema/definitions.ts'
import { WingFull } from '../../src/models/full.ts'
import {
	EQ_BANDS,
	SEND_LEAVES,
	STRIP_KINDS,
	STRIP_PARAMS,
	STRIP_SECTIONS,
	eqBandPath,
	resolve,
	sectionPath,
	sendPath,
	type Strip,
	type StripKind,
	type StripParam,
	type StripSection,
} from '../../src/paths/index.ts'

const { definitions } = loadSchema()

const COUNT: Record<StripKind, number> = {
	ch: WingFull.channels,
	aux: WingFull.auxes,
	bus: WingFull.busses,
	mtx: WingFull.matrices,
	main: WingFull.mains,
	dca: WingFull.dcas,
	mgrp: WingFull.mutegroups,
}
const strips = (kind: StripKind): Strip[] => Array.from({ length: COUNT[kind] }, (_, i) => ({ kind, index: i + 1 }))

/**
 * Kinds whose table paths the schema cannot confirm. The dump leaves out the children of model-dependent nodes, and
 * the overlay only adds the EQ bands of matrices and mains so far. WRP lists EQ bands for them (ch p.43, aux p.47, bus p.50).
 */
const KNOWN_MISSING_EQ_KINDS: StripKind[] = ['ch', 'aux', 'bus']

/** The dump has the source-dependent $g and $vph for channels 1 to 12 only, like the EQ bands above. */
const KNOWN_MISSING_INPUT_PARAMS: Partial<Record<StripParam, string[]>> = Object.fromEntries(
	(['gain', 'phantom'] as const).map((param) => [
		param,
		[...strips('ch').slice(12), ...strips('aux')].map((strip) => resolve(strip, param)!),
	]),
)

describe('every path the table produces exists in the schema', () => {
	it.each(Object.keys(STRIP_PARAMS) as StripParam[])('%s', (param) => {
		const missing = STRIP_KINDS.flatMap(strips)
			.map((strip) => resolve(strip, param))
			.filter((path): path is string => path !== undefined && !definitions.has(path))
		expect(missing).toEqual(KNOWN_MISSING_INPUT_PARAMS[param] ?? [])
	})

	it('sends', () => {
		const missing: string[] = []
		for (const [srcKind, dests] of Object.entries(SEND_LEAVES) as [StripKind, Record<string, readonly string[]>][]) {
			for (const [destKind, leaves] of Object.entries(dests) as [StripKind, readonly ('on' | 'lvl' | 'pan')[]][]) {
				for (const src of strips(srcKind)) {
					for (const dest of strips(destKind)) {
						for (const leaf of leaves) {
							const path = sendPath(src, dest, leaf)!
							if (!definitions.has(path)) missing.push(path)
						}
					}
				}
			}
		}
		expect(missing).toEqual([])
	})

	it('EQ bands, except the kinds the schema cannot confirm', () => {
		const missing: string[] = []
		for (const [kind, bands] of Object.entries(EQ_BANDS) as [StripKind, readonly string[]][]) {
			if (KNOWN_MISSING_EQ_KINDS.includes(kind)) continue
			for (const strip of strips(kind)) {
				for (const band of bands) {
					for (const parameter of ['gain', 'frequency', 'q'] as const) {
						const path = eqBandPath(strip, band, parameter)!
						if (!definitions.has(path)) missing.push(path)
					}
				}
			}
		}
		expect(missing).toEqual([])
	})
})

describe('sections', () => {
	it('name exactly the flat processing nodes the schema has, for every strip', () => {
		const tableNodes: string[] = []
		const schemaNodes: string[] = []
		for (const section of Object.keys(STRIP_SECTIONS) as StripSection[]) {
			for (const strip of STRIP_KINDS.flatMap(strips)) {
				const path = sectionPath(strip, section)
				if (path !== undefined) tableNodes.push(path)
				const candidate = `/${strip.kind}/${strip.index}/${section}`
				if (definitions.get(candidate)?.type === 'node') schemaNodes.push(candidate)
			}
		}
		expect(tableNodes).toEqual(schemaNodes)
		const nested = [...definitions.keys()].filter((path) =>
			tableNodes.some((node) => path.startsWith(`${node}/`) && path.slice(node.length + 1).includes('/')),
		)
		expect(nested).toEqual([])
	})
})

describe('the schema has paths the table leaves out', () => {
	// Pinned so a table change shows up here; each one is a decision, not necessarily a bug
	it('per kind, for instance 1', () => {
		const omitted: string[] = []
		for (const [param, kinds] of Object.entries(STRIP_PARAMS) as [StripParam, object][]) {
			const leaves = new Set(Object.values(kinds) as string[])
			for (const kind of STRIP_KINDS) {
				if (kind in kinds) continue
				for (const leaf of leaves) {
					const path = `/${kind}/1/${leaf}`
					if (definitions.has(path)) omitted.push(`${param}: ${path}`)
				}
			}
		}
		expect(omitted).toEqual([
			'shownName: /bus/1/$name',
			'shownColor: /bus/1/$col',
			'delayOn: /aux/1/in/set/dlyon',
			'delayMode: /aux/1/in/set/dlymode',
			'delayAmount: /aux/1/in/set/dly',
			'eqModel: /aux/1/eq/mdl',
			'eqModel: /bus/1/eq/mdl',
			'eqModel: /mtx/1/eq/mdl',
			'eqModel: /main/1/eq/mdl',
		])
	})
})
