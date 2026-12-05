import { describe, expect, it } from 'vitest'
import { WingFull } from '../../models/full.js'
import {
	EQ_BANDS,
	STRIP_KINDS,
	STRIP_PARAMS,
	eqBandPath,
	mainAssignSelPath,
	match,
	parseStrip,
	resolve,
	resolveSel,
	sendPath,
	sendSelPath,
	sendTapSelPath,
	stripId,
	stripPath,
	type SendLeaf,
	type Strip,
	type StripKind,
	type StripParam,
} from '../index.js'

const COUNT: Record<StripKind, number> = {
	ch: WingFull.channels,
	aux: WingFull.auxes,
	bus: WingFull.busses,
	mtx: WingFull.matrices,
	main: WingFull.mains,
	dca: WingFull.dcas,
	mgrp: WingFull.mutegroups,
}

const SEND_LEAVES_ALL: SendLeaf[] = ['on', 'lvl', 'pan', 'mode', 'pre', 'plink', 'pon']

const strips = (kind: StripKind): Strip[] => Array.from({ length: COUNT[kind] }, (_, i) => ({ kind, index: i + 1 }))

describe('parseStrip', () => {
	it.each(STRIP_KINDS)('round-trips every %s selection through stripId', (kind) => {
		for (const strip of strips(kind)) expect(parseStrip(stripId(strip))).toEqual(strip)
	})

	// Selections can come from expressions, which may pad the index or end in a slash
	it.each([
		['/ch/01', { kind: 'ch', index: 1 }],
		['/ch/1/', { kind: 'ch', index: 1 }],
		['/bus/016/', { kind: 'bus', index: 16 }],
	])('accepts %j', (sel, strip) => {
		expect(parseStrip(sel)).toEqual(strip)
	})

	it.each([
		'',
		'/ch',
		'/ch/',
		'/ch/0',
		'/ch/00',
		'/ch/-1',
		'/ch/+1',
		'/ch/1.0',
		'/ch/x',
		'/ch/1//',
		'/ch/1/mute',
		'/mute/1',
		'ch/1',
		'/mtx/1/dir',
		'/cfg/mon/1',
	])('rejects %j', (sel) => {
		expect(parseStrip(sel)).toBeUndefined()
	})
})

describe('table paths', () => {
	it.each([
		['/ch/1', 'mute', '/ch/1/mute'],
		['/ch/40', 'fader', '/ch/40/fdr'],
		['/ch/5', 'solo', '/ch/5/$solo'],
		['/ch/7', 'shownName', '/ch/7/$name'],
		['/ch/2', 'gain', '/ch/2/in/set/$g'],
		['/ch/2', 'phantom', '/ch/2/in/set/$vph'],
		['/ch/4', 'delayAmount', '/ch/4/in/set/dly'],
		['/ch/9', 'mainConnectionGroup', '/ch/9/in/conn/grp'],
		['/ch/9', 'altConnectionIndex', '/ch/9/in/conn/altin'],
		['/ch/11', 'eqModel', '/ch/11/eq/mdl'],
		['/ch/12', 'dynamicsOn', '/ch/12/dyn/on'],
		['/aux/1', 'shownName', '/aux/1/$name'],
		['/bus/16', 'effectiveFader', '/bus/16/$fdr'],
		['/bus/2', 'delayAmount', '/bus/2/dly/dly'],
		['/main/4', 'postInsertOn', '/main/4/postins/on'],
		['/mtx/8', 'scribbleLight', '/mtx/8/led'],
		['/mtx/2', 'directInputSource', '/mtx/2/dir/in'],
		['/dca/16', 'fader', '/dca/16/fdr'],
		['/dca/1', 'name', '/dca/1/name'],
		['/mgrp/8', 'mute', '/mgrp/8/mute'],
		['/ch/01', 'mute', '/ch/1/mute'],
		['/ch/1/', 'mute', '/ch/1/mute'],
	] as [string, StripParam, string][])('%s %s', (sel, param, path) => {
		expect(resolveSel(sel, param)).toBe(path)
	})

	it.each([
		['/aux/1', 'delayOn'],
		['/dca/1', 'pan'],
		['/mgrp/1', 'fader'],
		['/bus/1', 'gain'],
		['/mtx/1/dir', 'fader'],
		['', 'mute'],
	] as [string, StripParam][])('%s has no %s', (sel, param) => {
		expect(resolveSel(sel, param)).toBeUndefined()
	})

	it.each([
		['/ch/1', '/bus/16', 'lvl', '/ch/1/send/16/lvl'],
		['/ch/40', '/main/4', 'on', '/ch/40/main/4/on'],
		['/ch/2', '/mtx/8', 'pan', '/ch/2/send/MX8/pan'],
		['/aux/1', '/bus/3', 'pan', '/aux/1/send/3/pan'],
		['/bus/1', '/bus/2', 'on', '/bus/1/send/2/on'],
		['/bus/16', '/main/4', 'lvl', '/bus/16/main/4/lvl'],
		['/main/1', '/mtx/8', 'lvl', '/main/1/send/MX8/lvl'],
		['/ch/1', '/mtx/2', 'mode', '/ch/1/send/MX2/mode'],
		['/aux/1', '/main/2', 'pre', '/aux/1/main/2/pre'],
		['/bus/1', '/bus/2', 'pre', '/bus/1/send/2/pre'],
		['/main/1', '/mtx/3', 'pre', '/main/1/send/MX3/pre'],
		['/ch/1', '/bus/2', 'plink', '/ch/1/send/2/plink'],
		['/aux/8', '/mtx/8', 'plink', '/aux/8/send/MX8/plink'],
		['/ch/40', '/mtx/1', 'pon', '/ch/40/send/MX1/pon'],
		['/aux/1', '/bus/16', 'pon', '/aux/1/send/16/pon'],
	] as [string, string, SendLeaf, string][])('send %s to %s %s', (src, dest, leaf, path) => {
		expect(sendSelPath(src, dest, leaf)).toBe(path)
	})

	it.each([
		['/bus/1', '/bus/2', 'pan'],
		['/main/1', '/mtx/1', 'pan'],
		['/main/1', '/bus/1', 'on'],
		['/dca/1', '/bus/1', 'on'],
		['/ch/1', '/ch/2', 'lvl'],
		['/ch/1', '/bus/1', 'pre'],
		['/ch/1', '/main/1', 'mode'],
		['/bus/1', '/mtx/1', 'mode'],
		['/ch/1', '/main/1', 'plink'],
		['/bus/1', '/bus/2', 'plink'],
		['/main/1', '/mtx/1', 'pon'],
	] as [string, string, SendLeaf][])('has no send %s to %s %s', (src, dest, leaf) => {
		expect(sendSelPath(src, dest, leaf)).toBeUndefined()
	})

	it.each([
		['/ch/1', '/bus/2', { path: '/ch/1/send/2/mode', kind: 'mode' }],
		['/aux/1', '/mtx/3', { path: '/aux/1/send/MX3/mode', kind: 'mode' }],
		['/ch/1', '/main/2', { path: '/ch/1/main/2/pre', kind: 'pre' }],
		['/bus/1', '/bus/2', { path: '/bus/1/send/2/pre', kind: 'pre' }],
		['/main/1', '/mtx/3', { path: '/main/1/send/MX3/pre', kind: 'pre' }],
		['/main/1', '/bus/1', undefined],
		['/dca/1', '/bus/1', undefined],
	])('taps the send %s to %s at %o', (src, dest, tap) => {
		expect(sendTapSelPath(src, dest)).toEqual(tap)
	})

	it('has four parametric EQ bands on channels and auxes and six elsewhere', () => {
		expect(eqBandPath({ kind: 'ch', index: 11 }, '4', 'q')).toBe('/ch/11/eq/4q')
		expect(eqBandPath({ kind: 'aux', index: 1 }, '5', 'gain')).toBeUndefined()
		expect(eqBandPath({ kind: 'mtx', index: 2 }, '6', 'frequency')).toBe('/mtx/2/eq/6f')
		expect(eqBandPath({ kind: 'bus', index: 1 }, 'h', 'gain')).toBe('/bus/1/eq/hg')
		expect(eqBandPath({ kind: 'dca', index: 1 }, 'l', 'gain')).toBeUndefined()
	})
})

describe('mainAssignSelPath', () => {
	// WRP: /ch/N/main/M/on, /aux/N/main/M/on and /bus/N/main/M/on are the Main M on switches, M = 1..4
	it.each(['/ch/1', '/aux/8', '/bus/16'])('resolves %s to each of the four mains', (sel) => {
		for (const main of [1, 2, 3, 4]) {
			expect(mainAssignSelPath(sel, `/main/${main}`)).toBe(`${sel}/main/${main}/on`)
		}
	})

	it.each(['/mtx/1', '/main/1', '/dca/1', '/mgrp/1', 'nonsense'])('is undefined for %s', (sel) => {
		expect(mainAssignSelPath(sel, '/main/1')).toBeUndefined()
	})

	it.each(['/main/0', '/main/5', '/bus/1', ''])('is undefined for main %j', (main) => {
		expect(mainAssignSelPath('/ch/1', main)).toBeUndefined()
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
		for (const srcKind of STRIP_KINDS) {
			for (const destKind of STRIP_KINDS) {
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
		'/ch/01/mute',
		'/ch//mute',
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
