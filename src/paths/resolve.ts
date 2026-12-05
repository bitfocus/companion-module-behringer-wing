import type { EqBandParameter } from '../choices/eq.js'
import { STRIP_KINDS, isStripKind, parseIndex, parseStrip, stripId, type Strip, type StripKind } from './strip.js'
import {
	EQ_BANDS,
	EQ_SUFFIX,
	SEND_LEAVES,
	SEND_NODE,
	STRIP_PARAMS,
	STRIP_SECTIONS,
	type EqBand,
	type KindsWith,
	type SendDestKind,
	type SendLeaf,
	type StripParam,
	type StripSection,
} from './table.js'

/**
 * @returns the path of `param` on `strip`, or undefined when that kind has no such parameter
 */
export function resolve(strip: Strip, param: StripParam): string | undefined {
	const leaf = (STRIP_PARAMS[param] as Partial<Record<StripKind, string>>)[strip.kind]
	return leaf === undefined ? undefined : `${stripId(strip)}/${leaf}`
}

/**
 * @param sel a strip selection as the option values hold it, such as `/ch/1`
 * @returns the path of `param` on that strip, or undefined when `sel` names no strip or the strip has no `param`
 */
export function resolveSel(sel: string, param: StripParam): string | undefined {
	const strip = parseStrip(sel)
	return strip && resolve(strip, param)
}

/**
 * Like `resolve`, for code that knows the kind at compile time: a kind without `param` does not compile.
 * @returns the path of `param` on `strip`
 */
export function stripPath<P extends StripParam>(strip: Strip<KindsWith<P>>, param: P): string {
	return resolve(strip, param)!
}

export function sectionPath(strip: Strip, section: StripSection): string | undefined {
	const node = (STRIP_SECTIONS[section] as Partial<Record<StripKind, string>>)[strip.kind]
	return node === undefined ? undefined : `${stripId(strip)}/${node}`
}

/**
 * @returns the path of a send's leaf, or undefined when the desk has no such send or the send no such leaf
 */
export function sendPath(src: Strip, dest: Strip, leaf: SendLeaf): string | undefined {
	const leaves = (SEND_LEAVES as Partial<Record<StripKind, Partial<Record<StripKind, readonly string[]>>>>)[src.kind]
	if (!leaves?.[dest.kind]?.includes(leaf)) return undefined
	return `${stripId(src)}/${SEND_NODE[dest.kind as SendDestKind]}${dest.index}/${leaf}`
}

/**
 * @param src the source selection, such as `/ch/1`
 * @param dest the destination selection, such as `/mtx/2`
 * @returns the path of the send's leaf, or undefined when either names no strip or the desk has no such send leaf
 */
export function sendSelPath(src: string, dest: string, leaf: SendLeaf): string | undefined {
	const from = parseStrip(src)
	const to = parseStrip(dest)
	return from && to && sendPath(from, to, leaf)
}

/** @returns undefined when either id names no strip or the desk has no such send */
export function sendTapSelPath(src: string, dest: string): { path: string; kind: 'mode' | 'pre' } | undefined {
	const mode = sendSelPath(src, dest, 'mode')
	if (mode) return { path: mode, kind: 'mode' }
	const pre = sendSelPath(src, dest, 'pre')
	return pre ? { path: pre, kind: 'pre' } : undefined
}

const MAIN_COUNT = 4

/**
 * @param sel the strip selection, such as `/ch/1`
 * @param main the main selection, `/main/1` to `/main/4`
 * @returns undefined when either names no strip or the strip cannot be assigned to a main
 */
export function mainAssignSelPath(sel: string, main: string): string | undefined {
	const to = parseStrip(main)
	if (to?.kind !== 'main' || to.index > MAIN_COUNT) return undefined
	return sendSelPath(sel, main, 'on')
}

/**
 * @param band `l`, `1` to `6` or `h`
 * @returns the path of one parameter of a WING EQ band, or undefined when the strip has no such band
 */
export function eqBandPath(strip: Strip, band: string, parameter: EqBandParameter): string | undefined {
	const bands = (EQ_BANDS as Partial<Record<StripKind, readonly string[]>>)[strip.kind]
	if (!bands?.includes(band)) return undefined
	return `${stripId(strip)}/eq/${band}${EQ_SUFFIX[parameter]}`
}

export type PathMatch =
	| { type: 'strip'; strip: Strip; param: StripParam }
	| { type: 'eq'; strip: Strip; band: EqBand; parameter: EqBandParameter }
	| { type: 'send'; src: Strip; dest: Strip; leaf: SendLeaf }

type LeafMatch = { type: 'strip'; param: StripParam } | { type: 'eq'; band: EqBand; parameter: EqBandParameter }

// Per kind: path below the strip → what it is. Built once by inverting the tables.
const LEAVES = new Map<StripKind, Map<string, LeafMatch>>(STRIP_KINDS.map((kind) => [kind, new Map()]))
for (const [param, kinds] of Object.entries(STRIP_PARAMS) as [StripParam, Partial<Record<StripKind, string>>][]) {
	for (const [kind, leaf] of Object.entries(kinds) as [StripKind, string][]) {
		LEAVES.get(kind)!.set(leaf, { type: 'strip', param })
	}
}
for (const [kind, bands] of Object.entries(EQ_BANDS) as [StripKind, readonly EqBand[]][]) {
	for (const band of bands) {
		for (const [parameter, suffix] of Object.entries(EQ_SUFFIX) as [EqBandParameter, string][]) {
			LEAVES.get(kind)!.set(`eq/${band}${suffix}`, { type: 'eq', band, parameter })
		}
	}
}

/**
 * The inverse of `resolve`, `sendPath` and `eqBandPath`. Strip indexes are not checked against a desk model.
 * @param address an incoming OSC address, such as `/ch/1/send/MX2/on`
 * @returns what the address is, or undefined when no table entry produces it
 */
export function match(address: string): PathMatch | undefined {
	const [root, kind, index, ...rest] = address.split('/')
	const n = parseIndex(index)
	if (root !== '' || kind === undefined || !isStripKind(kind) || n === undefined) return undefined
	const strip: Strip = { kind, index: n }

	const hit = LEAVES.get(kind)!.get(rest.join('/'))
	if (hit) return { ...hit, strip }

	if (rest.length !== 3) return undefined
	const [section, node, leaf] = rest
	for (const [destKind, prefix] of Object.entries(SEND_NODE) as [SendDestKind, string][]) {
		const nodePath = `${section}/${node}`
		if (!nodePath.startsWith(prefix)) continue
		const dest = parseStrip(`/${destKind}/${nodePath.slice(prefix.length)}`)
		// Checking against the forward direction keeps the two from drifting apart
		if (dest && sendPath(strip, dest, leaf as SendLeaf) === address) {
			return { type: 'send', src: strip, dest, leaf: leaf as SendLeaf }
		}
	}
	return undefined
}
