import { describe, expect, it } from 'vitest'
import { toNativeValue, toOscArg, toOscArgs } from '../convert.js'
import type { NodeDefinition } from '../protocol.js'
import { getStripIndexFromSelidx } from '../../actions/utils.js'

const node = (definition: Partial<NodeDefinition> & Pick<NodeDefinition, 'type'>): NodeDefinition => ({
	parent: 1,
	id: 2,
	index: 0,
	name: 'x',
	longname: '',
	readOnly: false,
	...definition,
})

const COLOUR = node({ type: 'int', min: 1, max: 18 })
const SRCSIN = node({ type: 'int', min: 1, max: 64 })
const MUTE = node({ type: 'int', min: 0, max: 1 })
const FADER = node({ type: 'fdr', unit: 'dB' })
const PAN = node({ type: 'linf', min: -100, max: 100, steps: 201 })
const FREQ = node({ type: 'logf', unit: 'Hz', min: 20, max: 20000, steps: 961 })
const LEQ = node({
	type: 'enum',
	items: [
		{ item: 'PEQ', longitem: 'PARAMETRIC' },
		{ item: 'SHV', longitem: 'SHELVING' },
	],
})
const RATIO = node({
	type: 'fenum',
	items: [
		{ item: 1.5, longitem: '1.5:1' },
		{ item: 4, longitem: '4:1' },
		{ item: 5, longitem: '5:1' },
	],
})
const NAME = node({ type: 'string', maxLength: 16 })
const SELIDX = node({ type: 'int', min: 1, max: 76 })

describe('toOscArg', () => {
	it('offsets an int with a non-zero minimum by its minimum, as the OSC int argument is', () => {
		expect(toOscArg(COLOUR, { type: 'i', value: 1 })).toEqual({ type: 'i', value: 0 })
		expect(toOscArg(SRCSIN, { type: 'i', value: 41 })).toEqual({ type: 'i', value: 40 })
	})

	it('keeps an int with a zero minimum', () => {
		expect(toOscArg(MUTE, { type: 'i', value: 1 })).toEqual({ type: 'i', value: 1 })
	})

	it('gives a fader at -oo as -144 dB', () => {
		expect(toOscArg(FADER, { type: 'f', value: -144 })).toEqual({ type: 'f', value: -144 })
	})

	it('gives a float as its value, not the text an OSC Get answers', () => {
		expect(toOscArg(FREQ, { type: 'f', value: 1200 })).toEqual({ type: 'f', value: 1200 })
	})

	it('gives a string enum as its item and a float enum as its number', () => {
		expect(toOscArg(LEQ, { type: 's', value: 'SHV' })).toEqual({ type: 's', value: 'SHV' })
		expect(toOscArg(LEQ, { type: 'i', value: 1 })).toEqual({ type: 's', value: 'SHV' })
		expect(toOscArg(RATIO, { type: 'f', value: 4 })).toEqual({ type: 'f', value: 4 })
	})

	it('gives a string as a string', () => {
		expect(toOscArg(NAME, { type: 's', value: 'Kick' })).toEqual({ type: 's', value: 'Kick' })
	})

	it('gives selidx as the 0-based int of an OSC event, so channel 40 stays strip 40', () => {
		const channel40 = toOscArg(SELIDX, { type: 'i', value: 40 })
		expect(channel40).toEqual({ type: 'i', value: 39 })
		expect(getStripIndexFromSelidx(channel40)).toBe(40)
	})
})

describe('toOscArgs', () => {
	it('gives an int with a non-zero minimum its value as text before the offset int, as an OSC Get reply does', () => {
		expect(toOscArgs(COLOUR, { type: 'i', value: 9 })).toEqual([
			{ type: 's', value: '9' },
			{ type: 'i', value: 8 },
		])
	})

	it('gives any other value as the one OSC argument', () => {
		expect(toOscArgs(MUTE, { type: 'i', value: 1 })).toEqual([{ type: 'i', value: 1 }])
		expect(toOscArgs(FADER, { type: 'f', value: -3 })).toEqual([{ type: 'f', value: -3 }])
	})
})

describe('toNativeValue', () => {
	it('takes an OSC int as the value an OSC set gives, with no offset by the minimum', () => {
		expect(toNativeValue(COLOUR, { type: 'i', value: 9 })).toEqual({ type: 'i', value: 9 })
		expect(toNativeValue(SRCSIN, { type: 'i', value: 40 })).toEqual({ type: 'i', value: 40 })
		expect(toNativeValue(MUTE, { type: 'i', value: 1 })).toEqual({ type: 'i', value: 1 })
	})

	it('reads an int sent as text as the real value, as the OSC text argument shows it', () => {
		expect(toNativeValue(COLOUR, { type: 's', value: '3' })).toEqual({ type: 'i', value: 3 })
		expect(toNativeValue(COLOUR, { type: 's', value: 'red' })).toBeUndefined()
	})

	it('turns the OSC toggle -1 into a click', () => {
		expect(toNativeValue(MUTE, { type: 'i', value: -1 })).toEqual({ type: 'click' })
		expect(toNativeValue(LEQ, { type: 'i', value: -1 })).toEqual({ type: 'click' })
	})

	it('sends a number to a float node as a float, and -oo as -144 dB', () => {
		expect(toNativeValue(PAN, { type: 'i', value: 50 })).toEqual({ type: 'f', value: 50 })
		expect(toNativeValue(PAN, { type: 'i', value: -1 })).toEqual({ type: 'f', value: -1 })
		expect(toNativeValue(FADER, { type: 'f', value: -6.5 })).toEqual({ type: 'f', value: -6.5 })
		expect(toNativeValue(FADER, { type: 's', value: '-oo' })).toEqual({ type: 'f', value: -144 })
		expect(toNativeValue(FREQ, { type: 's', value: '1k20' })).toEqual({ type: 'f', value: 1200 })
	})

	it('sends a string enum index as its item, clamped to the items', () => {
		expect(toNativeValue(LEQ, { type: 'i', value: 1 })).toEqual({ type: 's', value: 'SHV' })
		expect(toNativeValue(LEQ, { type: 'i', value: 5 })).toEqual({ type: 's', value: 'SHV' })
		expect(toNativeValue(LEQ, { type: 's', value: 'PEQ' })).toEqual({ type: 's', value: 'PEQ' })
	})

	it('sends a float enum int as the value of the item at that index, clamped to the items', () => {
		expect(toNativeValue(RATIO, { type: 'i', value: 1 })).toEqual({ type: 'f', value: 4 })
		expect(toNativeValue(RATIO, { type: 'i', value: 5 })).toEqual({ type: 'f', value: 5 })
	})

	it('sends a float enum float or text as the value', () => {
		expect(toNativeValue(RATIO, { type: 'f', value: 4 })).toEqual({ type: 'f', value: 4 })
		expect(toNativeValue(RATIO, { type: 's', value: '1.5' })).toEqual({ type: 'f', value: 1.5 })
	})

	it('sends anything to a string node as a string', () => {
		expect(toNativeValue(NAME, { type: 's', value: 'Kick' })).toEqual({ type: 's', value: 'Kick' })
		expect(toNativeValue(NAME, { type: 'i', value: 7 })).toEqual({ type: 's', value: '7' })
	})
})
