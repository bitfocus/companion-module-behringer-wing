import { expect, it } from 'vitest'
import { NATIVE_NODE_IDS, NATIVE_PROBE } from '../node-ids.js'

it('holds the ids a WING Compact on FW 3.1.1 answered to', () => {
	expect(NATIVE_NODE_IDS.get('/ch/40/mute')).toBe(-345508572)
	expect(NATIVE_NODE_IDS.get('/ch/40/fdr')).toBe(1364432462)
	expect(NATIVE_PROBE).toEqual({ path: '/$ctl/$stat/selidx', id: -2018640324 })
})

it('covers the mute and fader of channels 1 to 40, each with its own id', () => {
	expect(NATIVE_NODE_IDS.size).toBe(80)
	expect(new Set(NATIVE_NODE_IDS.values()).size).toBe(80)
	expect(NATIVE_NODE_IDS.has('/ch/1/mute')).toBe(true)
	expect(NATIVE_NODE_IDS.has('/ch/40/fdr')).toBe(true)
})
