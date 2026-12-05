import type { EqBandParameter } from '../choices/eq.js'
import type { StripKind } from './strip.js'

type KindPaths = Partial<Record<StripKind, string>>

const ALL = { ch: '', aux: '', bus: '', mtx: '', main: '', dca: '', mgrp: '' } as const
const PROCESSED = { ch: '', aux: '', bus: '', mtx: '', main: '' } as const
const FADERS = { ...PROCESSED, dca: '' } as const
const INPUTS = { ch: '', aux: '' } as const
const SHOWN = { ch: '', aux: '', mtx: '', main: '' } as const

/** The same leaf for every kind of `kinds` */
function on<K extends StripKind, L extends string>(kinds: Readonly<Record<K, ''>>, leaf: L): Record<K, L> {
	return Object.fromEntries(Object.keys(kinds).map((kind) => [kind, leaf])) as Record<K, L>
}

/**
 * Each logical strip parameter, with its path below `/<kind>/<index>` for every kind that has it.
 * A kind left out has no such parameter. The leaves for one kind must all differ, since `match` inverts this table.
 */
export const STRIP_PARAMS = {
	name: on(ALL, 'name'),
	// Only $name and $col follow a source linked to the strip. The schema lists them for buses too; unchecked on a console.
	shownName: on(SHOWN, '$name'),
	color: on(FADERS, 'col'),
	shownColor: on(SHOWN, '$col'),
	icon: on(FADERS, 'icon'),
	scribbleLight: on(FADERS, 'led'),
	mute: on(ALL, 'mute'),
	effectiveMute: on(PROCESSED, '$mute'),
	fader: on(FADERS, 'fdr'),
	effectiveFader: on(PROCESSED, '$fdr'),
	pan: on(PROCESSED, 'pan'),
	solo: on(FADERS, '$solo'),
	gain: on(INPUTS, 'in/set/$g'),
	phantom: on(INPUTS, 'in/set/$vph'),
	autoSourceSwitch: on(INPUTS, 'in/set/srcauto'),
	altSource: on(INPUTS, 'in/set/altsrc'),
	mainConnectionGroup: on(INPUTS, 'in/conn/grp'),
	mainConnectionIndex: on(INPUTS, 'in/conn/in'),
	altConnectionGroup: on(INPUTS, 'in/conn/altgrp'),
	altConnectionIndex: on(INPUTS, 'in/conn/altin'),
	delayOn: { ch: 'in/set/dlyon', bus: 'dly/on', mtx: 'dly/on', main: 'dly/on' },
	delayMode: { ch: 'in/set/dlymode', bus: 'dly/mode', mtx: 'dly/mode', main: 'dly/mode' },
	delayAmount: { ch: 'in/set/dly', bus: 'dly/dly', mtx: 'dly/dly', main: 'dly/dly' },
	phaseInvert: on(PROCESSED, 'in/set/inv'),
	filterModel: { ch: 'flt/mdl' },
	lowCutOn: { ch: 'flt/lc' },
	highCutOn: { ch: 'flt/hc' },
	processOrder: { ch: 'proc' },
	gateOn: { ch: 'gate/on' },
	eqOn: on(PROCESSED, 'eq/on'),
	eqModel: { ch: 'eq/mdl' },
	dynamicsOn: on(PROCESSED, 'dyn/on'),
	preInsertOn: on(PROCESSED, 'preins/on'),
	postInsertOn: { ch: 'postins/on', bus: 'postins/on', mtx: 'postins/on', main: 'postins/on' },
	directInputOn: { mtx: 'dir/on' },
	directInputLevel: { mtx: 'dir/lvl' },
	directInputInvert: { mtx: 'dir/inv' },
	directInputSource: { mtx: 'dir/in' },
} as const satisfies Record<string, KindPaths>

export type StripParam = keyof typeof STRIP_PARAMS
/** The kinds that have parameter `P`, e.g. `KindsWith<'delayOn'>` is `'ch' | 'bus' | 'mtx' | 'main'` */
export type KindsWith<P extends StripParam> = keyof (typeof STRIP_PARAMS)[P] & StripKind

/** Processing nodes whose leaves all sit directly below them, by kind. */
export const STRIP_SECTIONS = {
	eq: on(PROCESSED, 'eq'),
	dyn: on(PROCESSED, 'dyn'),
	gate: { ch: 'gate' },
	flt: { ch: 'flt' },
} as const satisfies Record<string, KindPaths>
export type StripSection = keyof typeof STRIP_SECTIONS

/** Send node below the source strip, by destination kind; the destination index follows the prefix. */
export const SEND_NODE = { bus: 'send/', mtx: 'send/MX', main: 'main/' } as const
export type SendDestKind = keyof typeof SEND_NODE

/**
 * Leaves of each send, by source kind and destination kind. Bus and main sends have no pan.
 * The tap is `mode` (PRE, POST or GRP) on channel and aux sends to busses and matrices, and a `pre` switch on all others.
 */
export const SEND_LEAVES = {
	ch: {
		bus: ['on', 'lvl', 'pan', 'mode', 'plink', 'pon'],
		mtx: ['on', 'lvl', 'pan', 'mode', 'plink', 'pon'],
		main: ['on', 'lvl', 'pre'],
	},
	aux: {
		bus: ['on', 'lvl', 'pan', 'mode', 'plink', 'pon'],
		mtx: ['on', 'lvl', 'pan', 'mode', 'plink', 'pon'],
		main: ['on', 'lvl', 'pre'],
	},
	bus: { bus: ['on', 'lvl', 'pre'], mtx: ['on', 'lvl', 'pre'], main: ['on', 'lvl', 'pre'] },
	main: { mtx: ['on', 'lvl', 'pre'] },
} as const satisfies Partial<Record<StripKind, Partial<Record<SendDestKind, readonly string[]>>>>
export type SendSourceKind = keyof typeof SEND_LEAVES
export type SendLeaf = 'on' | 'lvl' | 'pan' | 'mode' | 'pre' | 'plink' | 'pon'

/** EQ bands of the WING EQ model per kind; other EQ models have other children. */
export const EQ_BANDS = {
	ch: ['l', '1', '2', '3', '4', 'h'],
	aux: ['l', '1', '2', '3', '4', 'h'],
	bus: ['l', '1', '2', '3', '4', '5', '6', 'h'],
	mtx: ['l', '1', '2', '3', '4', '5', '6', 'h'],
	main: ['l', '1', '2', '3', '4', '5', '6', 'h'],
} as const satisfies Partial<Record<StripKind, readonly string[]>>
export type EqKind = keyof typeof EQ_BANDS
export type EqBand = (typeof EQ_BANDS)[EqKind][number]

export const EQ_SUFFIX: Record<EqBandParameter, string> = { gain: 'g', frequency: 'f', q: 'q' }
