import type { ModelSpec } from '../models/types.js'

/** The strip types with V2 meters, named like their variable prefixes. */
export type MeterKind = 'ch' | 'aux' | 'bus' | 'main' | 'mtx'

export interface MeterStrip {
	kind: MeterKind
	/** Counts from 1. */
	index: number
}

/** Request tokens of the V2 meter types. */
export const METER_TOKENS: Record<MeterKind, number> = { ch: 0xab, aux: 0xac, bus: 0xad, main: 0xae, mtx: 0xaf }

/** Every V2 block has 11 int16 words, whatever the strip type. */
export const METER_BLOCK_BYTES = 22
export const METER_HEADER_BYTES = 4

/** The words the module reads from each block, in block order, as variable id suffixes. */
export const METER_WORDS = ['meter_in_l', 'meter_in_r', 'meter_out_l', 'meter_out_r'] as const

export interface MeterPlan {
	readonly strips: readonly MeterStrip[]
	/** Type and index byte pairs, in the order the packets carry the blocks. */
	readonly requestBody: readonly number[]
	/** The smallest packet that holds every block of the plan. */
	readonly packetLength: number
	/** The variable id of each word read, `METER_WORDS.length` per strip in strip order. */
	readonly variableIds: readonly string[]
}

/** How many strips of a kind the model has. */
export function meterStripCount(kind: MeterKind, model: ModelSpec): number {
	switch (kind) {
		case 'ch':
			return model.channels
		case 'aux':
			return model.auxes
		case 'bus':
			return model.busses
		case 'main':
			return model.mains
		case 'mtx':
			return model.matrices
	}
}

export type MeterWord = (typeof METER_WORDS)[number]

export function meterVariableId(strip: MeterStrip, word: MeterWord): string {
	return `${strip.kind}${strip.index}_${word}`
}

/** The variable ids of one strip's meters, in `METER_WORDS` order. */
export function meterVariableIds(strip: MeterStrip): string[] {
	return METER_WORDS.map((word) => meterVariableId(strip, word))
}

/**
 * The meters to request: every strip of each kind, kinds in the given order.
 * @param kinds the kinds to include; repeats are ignored
 * @param model sets the number of strips of each kind
 */
export function buildMeterPlan(kinds: readonly MeterKind[], model: ModelSpec): MeterPlan {
	return meterPlanOf(
		[...new Set(kinds)].flatMap((kind) =>
			Array.from({ length: meterStripCount(kind, model) }, (_, i): MeterStrip => ({ kind, index: i + 1 })),
		),
	)
}

export function meterPlanOf(strips: readonly MeterStrip[]): MeterPlan {
	return {
		strips,
		requestBody: strips.flatMap((s) => [METER_TOKENS[s.kind], s.index - 1]),
		packetLength: METER_HEADER_BYTES + METER_BLOCK_BYTES * strips.length,
		variableIds: strips.flatMap(meterVariableIds),
	}
}

const KIND_ORDER = Object.keys(METER_TOKENS) as MeterKind[]

/** Every strip of the lists once, sorted by kind and index, so equal sets give equal plans. */
export function mergeMeterStrips(lists: Iterable<readonly MeterStrip[]>): MeterStrip[] {
	const unique = new Map<string, MeterStrip>()
	for (const list of lists) for (const strip of list) unique.set(`${strip.kind}${strip.index}`, strip)
	return [...unique.values()].sort(
		(a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) || a.index - b.index,
	)
}
