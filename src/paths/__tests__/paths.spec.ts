import { describe, expect, it } from 'vitest'
import * as Commands from '../../commands/index.js'
import * as ActionUtil from '../../actions/utils.js'
import { getEqBandCommand } from '../../actions/utils.js'
import { WingFull } from '../../models/full.js'
import type { EqBandParameter } from '../../choices/eq.js'
import {
	EQ_BANDS,
	SEND_NODE,
	STRIP_KINDS,
	STRIP_PARAMS,
	eqBandPath,
	match,
	parseStrip,
	resolve,
	resolveSel,
	sendPath,
	sendSelPath,
	stripId,
	stripPath,
	type SendLeaf,
	type Strip,
	type StripKind,
	type StripParam,
} from '../index.js'

type Builder = (...args: (number | string)[]) => string
type Namespace = Record<string, Builder | undefined>

const NAMESPACES: Record<StripKind, Namespace> = {
	ch: Commands.Channel,
	aux: Commands.Aux,
	bus: Commands.Bus,
	mtx: Commands.Matrix,
	main: Commands.Main,
	dca: Commands.Dca,
	mgrp: Commands.MuteGroup,
} as unknown as Record<StripKind, Namespace>

const COUNT: Record<StripKind, number> = {
	ch: WingFull.channels,
	aux: WingFull.auxes,
	bus: WingFull.busses,
	mtx: WingFull.matrices,
	main: WingFull.mains,
	dca: WingFull.dcas,
	mgrp: WingFull.mutegroups,
}

/** The old builder of each table parameter */
const BUILDER: Record<StripParam, string> = {
	name: 'Name',
	shownName: 'RealName',
	color: 'Color',
	shownColor: 'RealColor',
	icon: 'Icon',
	scribbleLight: 'ScribbleLight',
	mute: 'Mute',
	effectiveMute: 'EffectiveMute',
	fader: 'Fader',
	effectiveFader: 'EffectiveFader',
	pan: 'Pan',
	solo: 'Solo',
	gain: 'InputGain',
	phantom: 'InputPhantomPower',
	autoSourceSwitch: 'InputAutoSourceSwitch',
	altSource: 'InputAltSource',
	mainConnectionGroup: 'MainInputConnectionGroup',
	mainConnectionIndex: 'MainInputConnectionIndex',
	altConnectionGroup: 'AltInputConnectionGroup',
	altConnectionIndex: 'AltInputConnectionIndex',
	delayOn: 'DelayOn',
	delayMode: 'DelayMode',
	delayAmount: 'DelayAmount',
	filterModel: 'FilterModel',
	processOrder: 'ProcessOrder',
	gateOn: 'GateOn',
	eqOn: 'EqOn',
	eqModel: 'EqModel',
	dynamicsOn: 'DynamicsOn',
	preInsertOn: 'PreInsertOn',
	postInsertOn: 'PostInsertOn',
	directInputOn: 'DirectInputSwitch',
	directInputLevel: 'DirectInputLevel',
	directInputInvert: 'DirectInputInvert',
	directInputSource: 'DirectInputIn',
}

type Dispatcher = (sel: string, index: number) => string
const U = ActionUtil as unknown as Record<string, Dispatcher>
/** The old `startsWith` dispatcher of each parameter that had one */
const DISPATCHER: Partial<Record<StripParam, string>> = {
	name: 'getNameCommand',
	color: 'getColorCommand',
	icon: 'getIconCommand',
	scribbleLight: 'getScribblelightCommand',
	mute: 'getMuteCommand',
	effectiveMute: 'getEffectiveMuteCommand',
	fader: 'getFaderCommand',
	pan: 'getPanoramaCommand',
	solo: 'getSoloCommand',
	gain: 'getGainCommand',
	delayOn: 'getDelayOnCommand',
	delayMode: 'getDelayModeCommand',
	delayAmount: 'getDelayAmountCommand',
	gateOn: 'getGateEnableCommand',
	eqOn: 'getEqEnableCommand',
	dynamicsOn: 'getDynamicsEnableCommand',
	preInsertOn: 'getPreInsertOnCommand',
	postInsertOn: 'getPostInsertCommand',
}
const SEL_DISPATCHER: Partial<Record<StripParam, string>> = {
	autoSourceSwitch: 'getInputAutoSourceSwitchCommand',
	altSource: 'getInputAltSourceCommand',
	mainConnectionGroup: 'getMainInputConnectionGroupCommand',
	mainConnectionIndex: 'getMainInputConnectionIndexCommand',
	altConnectionGroup: 'getAltInputConnectionGroupCommand',
	altConnectionIndex: 'getAltInputConnectionIndexCommand',
}
const SEND_DISPATCHER: Record<SendLeaf, (src: string, dest: string) => string> = {
	on: ActionUtil.getSendMuteCommand,
	lvl: ActionUtil.getSendLevelCommand,
	pan: ActionUtil.getSendPanoramaCommand,
}

/** The old send builder prefix per destination kind: SendOn, MatrixSendOn, MainSendOn */
const SEND_BUILDER_PREFIX: Record<keyof typeof SEND_NODE, string> = { bus: '', mtx: 'Matrix', main: 'Main' }
const LEAF_BUILDER: Record<SendLeaf, string> = { on: 'On', lvl: 'Level', pan: 'Pan' }
const SEND_LEAVES_ALL: SendLeaf[] = ['on', 'lvl', 'pan']
const SEND_SOURCES: StripKind[] = ['ch', 'aux', 'bus', 'main']
const SEND_DESTS: (keyof typeof SEND_NODE)[] = ['bus', 'mtx', 'main']

const strips = (kind: StripKind): Strip[] => Array.from({ length: COUNT[kind] }, (_, i) => ({ kind, index: i + 1 }))

describe('parseStrip', () => {
	it.each(STRIP_KINDS)('round-trips every %s selection through stripId', (kind) => {
		for (const strip of strips(kind)) expect(parseStrip(stripId(strip))).toEqual(strip)
	})

	it.each(['', '/ch', '/ch/0', '/ch/01', '/ch/1/', '/ch/1/mute', '/mute/1', 'ch/1', '/mtx/1/dir', '/cfg/mon/1'])(
		'rejects %j',
		(sel) => {
			expect(parseStrip(sel)).toBeUndefined()
		},
	)
})

describe('resolve matches the old builders', () => {
	it.each(Object.keys(STRIP_PARAMS) as StripParam[])('%s on every kind and index', (param) => {
		for (const kind of STRIP_KINDS) {
			const old = NAMESPACES[kind][BUILDER[param]]
			for (const strip of strips(kind)) {
				// A kind the table leaves out must have had no builder either
				expect(resolve(strip, param)).toBe(old?.(strip.index))
			}
		}
	})

	it.each(Object.keys(DISPATCHER) as StripParam[])(
		'resolveSel as the %s dispatcher, which sent to an empty path',
		(param) => {
			for (const kind of STRIP_KINDS) {
				for (const strip of strips(kind)) {
					const sel = stripId(strip)
					expect(resolveSel(sel, param) ?? '').toBe(U[DISPATCHER[param]!](sel, strip.index))
				}
			}
		},
	)

	it.each(Object.keys(SEL_DISPATCHER) as StripParam[])('resolveSel as the %s dispatcher', (param) => {
		for (const kind of STRIP_KINDS) {
			for (const strip of strips(kind)) {
				const sel = stripId(strip)
				expect(resolveSel(sel, param) ?? '').toBe(U[SEL_DISPATCHER[param]!](sel, 0))
			}
		}
	})

	it('sendSelPath as the send dispatchers, which sent to an empty path', () => {
		for (const leaf of SEND_LEAVES_ALL) {
			for (const src of STRIP_KINDS.flatMap(strips)) {
				for (const dest of STRIP_KINDS.flatMap(strips)) {
					expect(sendSelPath(stripId(src), stripId(dest), leaf) ?? '').toBe(
						SEND_DISPATCHER[leaf](stripId(src), stripId(dest)),
					)
				}
			}
		}
	})

	it('sendPath on every source, destination and leaf', () => {
		for (const srcKind of SEND_SOURCES) {
			for (const destKind of SEND_DESTS) {
				for (const leaf of SEND_LEAVES_ALL) {
					const name = `${SEND_BUILDER_PREFIX[destKind]}Send${LEAF_BUILDER[leaf]}`
					const old = NAMESPACES[srcKind][name]
					for (const src of strips(srcKind)) {
						for (const dest of strips(destKind)) {
							expect(sendPath(src, dest, leaf)).toBe(old?.(src.index, dest.index))
						}
					}
				}
			}
		}
	})

	it('eqBandPath on every kind, band and parameter, as getEqBandCommand', () => {
		const parameters: EqBandParameter[] = ['gain', 'frequency', 'q']
		const anyBand = ['l', '1', '2', '3', '4', '5', '6', 'h', '7', 'x']
		for (const kind of STRIP_KINDS) {
			for (const strip of strips(kind)) {
				for (const band of anyBand) {
					for (const parameter of parameters) {
						expect(eqBandPath(strip, band, parameter)).toBe(getEqBandCommand(stripId(strip), band, parameter))
					}
				}
			}
		}
	})
})

describe('match inverts the table', () => {
	it('round-trips every strip parameter', () => {
		for (const [param, kinds] of Object.entries(STRIP_PARAMS) as [StripParam, object][]) {
			for (const kind of Object.keys(kinds) as StripKind[]) {
				for (const strip of strips(kind)) {
					expect(match(resolve(strip, param)!)).toEqual({ type: 'strip', strip, param })
				}
			}
		}
	})

	it('round-trips every send', () => {
		for (const srcKind of SEND_SOURCES) {
			for (const destKind of SEND_DESTS) {
				for (const leaf of SEND_LEAVES_ALL) {
					for (const src of strips(srcKind)) {
						for (const dest of strips(destKind)) {
							const path = sendPath(src, dest, leaf)
							if (path) expect(match(path)).toEqual({ type: 'send', src, dest, leaf })
						}
					}
				}
			}
		}
	})

	it('round-trips every EQ band', () => {
		for (const [kind, bands] of Object.entries(EQ_BANDS) as [StripKind, readonly string[]][]) {
			for (const strip of strips(kind)) {
				for (const band of bands) {
					for (const parameter of ['gain', 'frequency', 'q'] as const) {
						expect(match(eqBandPath(strip, band, parameter)!)).toEqual({ type: 'eq', strip, band, parameter })
					}
				}
			}
		}
	})

	it.each([
		'/ch/1/dly/on', // delay on lives under in/set for channels
		'/aux/1/in/set/dlyon', // in the schema, but not in the table
		'/dca/1/pan',
		'/bus/1/$name',
		'/ch/1/eq/5g', // channels stop at band 4
		'/main/1/send/1/on', // mains only send to matrices
		'/bus/1/send/MX1/pan',
		'/ch/1/send/MX01/on',
		'/ch/0/mute',
		'/ch/1/mute/x',
		'/cfg/mon/1/mute',
		'/ch/1/send/2/pre',
	])('does not match %s', (address) => {
		expect(match(address)).toBeUndefined()
	})

	it('maps each leaf of a kind to one parameter only', () => {
		for (const kind of STRIP_KINDS) {
			const leaves = Object.values(STRIP_PARAMS).flatMap(
				(kinds) => (kinds as Partial<Record<StripKind, string>>)[kind] ?? [],
			)
			expect(new Set(leaves).size).toBe(leaves.length)
		}
	})
})

describe('stripPath types', () => {
	it('accepts kinds that have the parameter and rejects others at compile time', () => {
		expect(stripPath({ kind: 'ch', index: 3 }, 'delayOn')).toBe('/ch/3/in/set/dlyon')
		expect(stripPath({ kind: 'main', index: 1 }, 'delayOn')).toBe('/main/1/dly/on')
		// Checked by the typecheck only
		const neverCalled = (): void => {
			// @ts-expect-error auxes have no delay on in the table
			stripPath({ kind: 'aux', index: 1 }, 'delayOn')
			// @ts-expect-error mute groups have no fader
			stripPath({ kind: 'mgrp', index: 1 }, 'fader')
			// @ts-expect-error no such parameter
			stripPath({ kind: 'ch', index: 1 }, 'volume')
		}
		expect(neverCalled).toBeTypeOf('function')
	})
})
