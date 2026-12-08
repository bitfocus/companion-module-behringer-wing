import { expect, it } from 'vitest'
import { NATIVE_NODE_IDS, NATIVE_PROBE } from '../node-ids.js'

it('holds the ids a WING Compact on FW 3.1.1 answered to', () => {
	expect(NATIVE_NODE_IDS.get('/ch/40/mute')).toBe(-345508572)
	expect(NATIVE_NODE_IDS.get('/ch/40/fdr')).toBe(1364432462)
	expect(NATIVE_PROBE).toEqual({ path: '/$ctl/$stat/selidx', id: -2018640324 })
})

it('holds the libwing ids of the other strip types', () => {
	expect(NATIVE_NODE_IDS.get('/aux/1/mute')).toBe(182242462)
	expect(NATIVE_NODE_IDS.get('/bus/1/fdr')).toBe(-2124736069)
	expect(NATIVE_NODE_IDS.get('/main/1/mute')).toBe(1784698283)
	expect(NATIVE_NODE_IDS.get('/mtx/1/fdr')).toBe(1352253062)
	expect(NATIVE_NODE_IDS.get('/dca/1/mute')).toBe(598275211)
})

it.each([
	['ch', 40],
	['aux', 8],
	['bus', 16],
	['main', 4],
	['mtx', 8],
	['dca', 16],
])('covers the mute and fader of %s 1 to %i', (kind, count) => {
	const paths = [...NATIVE_NODE_IDS.keys()].filter((path) => path.startsWith(`/${kind}/`) && !path.includes('$'))
	expect(paths).toHaveLength(2 * count)
	expect(paths).toEqual(expect.arrayContaining([`/${kind}/1/mute`, `/${kind}/${count}/fdr`]))
})

it.each([
	['ch', 40],
	['aux', 8],
	['bus', 16],
	['main', 4],
	['mtx', 8],
])('covers the $mute and $fdr of %s 1 to %i', (kind, count) => {
	const paths = [...NATIVE_NODE_IDS.keys()].filter((path) => path.startsWith(`/${kind}/`) && path.includes('$'))
	expect(paths).toHaveLength(2 * count)
	expect(paths).toEqual(expect.arrayContaining([`/${kind}/1/$mute`, `/${kind}/${count}/$fdr`]))
})

it('holds the libwing ids of the $ nodes', () => {
	expect(NATIVE_NODE_IDS.get('/ch/1/$mute')).toBe(646274259)
	expect(NATIVE_NODE_IDS.get('/ch/1/$fdr')).toBe(2118530164)
})

it('covers no mute group, no DCA $ node, and gives each node its own id', () => {
	expect(NATIVE_NODE_IDS.size).toBe(336)
	expect(new Set(NATIVE_NODE_IDS.values()).size).toBe(336)
	expect([...NATIVE_NODE_IDS.keys()].some((path) => path.startsWith('/mgrp/'))).toBe(false)
	expect([...NATIVE_NODE_IDS.keys()].some((path) => path.startsWith('/dca/') && path.includes('$'))).toBe(false)
})
