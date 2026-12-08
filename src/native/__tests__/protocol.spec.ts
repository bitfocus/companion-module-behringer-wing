import { describe, expect, it } from 'vitest'
import { createEngineReader, encodeNodeRead, encodeNodeSet } from '../protocol.js'

const MUTE_40 = -345508572
const SOLO_40 = 662549927
const hex = (text: string): Buffer => Buffer.from(text, 'hex')

describe('encoding', () => {
	it('writes a read and a set as the probe that a WING Compact answered', () => {
		expect(encodeNodeRead(MUTE_40).toString('hex')).toBe('dfd1d7eb67f524dc')
		expect(encodeNodeSet(MUTE_40, { type: 'i', value: 1 })?.toString('hex')).toBe('dfd1d7eb67f52401')
	})

	it('writes a fader level as a float in dB', () => {
		expect(encodeNodeSet(1364432462, { type: 'f', value: -6 })?.toString('hex')).toBe('dfd1d75153964ed5c0c00000')
	})

	it('writes a toggle as the click token that a WING Compact answered', () => {
		expect(encodeNodeSet(MUTE_40, { type: 'i', value: -1 })?.toString('hex')).toBe('dfd1d7eb67f524d8')
	})

	it('escapes 0xdf in the data', () => {
		expect(encodeNodeRead(0x01df0203).toString('hex')).toBe('dfd1d701dfde0203dc')
	})
})

describe('createEngineReader', () => {
	it('reads a read reply and change events as the WING Compact sent them', () => {
		const reader = createEngineReader()
		expect(reader.push(hex('dfd1d7eb67f52400ded70316209301'))).toEqual([
			{ id: MUTE_40, value: { type: 'i', value: 0 } },
			{ id: 0x03162093, value: { type: 'i', value: 1 } },
		])
	})

	it('reads floats, and tokens split across chunks', () => {
		const reader = createEngineReader()
		expect(reader.push(hex('dfd1d727'))).toEqual([])
		expect(reader.push(hex('7db5a7d5c0'))).toEqual([])
		expect(reader.push(hex('c00000'))).toEqual([{ id: SOLO_40, value: { type: 'f', value: -6 } }])
	})

	it('unescapes 0xdf in a node id', () => {
		expect(createEngineReader().push(hex('dfd1d701dfde020301'))).toEqual([
			{ id: 0x01df0203, value: { type: 'i', value: 1 } },
		])
	})

	it('skips other channels and values that follow no node id', () => {
		expect(createEngineReader().push(hex('dfd3d7eb67f52401dfd101dad7eb67f52401'))).toEqual([
			{ id: MUTE_40, value: { type: 'i', value: 1 } },
		])
	})
})
