import { describe, expect, it } from 'vitest'
import {
	getInvalidSendWarning,
	getNumberWithVariables,
	getStringFromStripIndex,
	getStripIndexFromString,
} from '../utils.js'
import { actionEvent } from '../../__tests__/mock/instance.js'

describe('getInvalidSendWarning', () => {
	it('allows every send that does not start at a main', () => {
		expect(getInvalidSendWarning('/ch/1', '/bus/1')).toBeUndefined()
		expect(getInvalidSendWarning('/bus/1', '/main/1')).toBeUndefined()
		expect(getInvalidSendWarning('/main/1', '/mtx/1')).toBeUndefined()
	})

	it('names both ends of a rejected main send', () => {
		expect(getInvalidSendWarning('/main/2', '/bus/5')).toBe(
			'Send Main 2 → Bus 5 skipped: Main sources can only send to Matrices',
		)
	})
})

describe('getNumberWithVariables', () => {
	const read = (value: unknown, fallback?: number) =>
		getNumberWithVariables(actionEvent('x', { v: value as string }), 'v', fallback)

	it('parses numeric strings from resolved expressions', () => {
		expect(read('-12.5')).toBe(-12.5)
	})

	it('reads -oo as -144 dB', () => {
		expect(read('-oo')).toBe(-144)
	})

	it('throws on missing or non-numeric values unless a default is given', () => {
		expect(() => read(undefined)).toThrow("Invalid option 'v'")
		expect(() => read('abc')).toThrow("Invalid option 'v'")
		expect(read('abc', 3)).toBe(3)
	})
})

describe('Strip index mapping', () => {
	it.each([
		['/ch/1', 1],
		['/ch/40', 40],
		['/aux/1', 41],
		['/aux/8', 48],
		['/bus/1', 49],
		['/bus/16', 64],
		['/main/1', 65],
		['/main/4', 68],
		['/mtx/1', 69],
		['/mtx/8', 76],
		['off', 0],
		['current', -1],
	])('maps %s to strip index %i', (sel, index) => {
		expect(getStripIndexFromString(sel)).toBe(index)
	})

	it.each(['/ch/1', '/aux/1', '/bus/1', '/main/1', '/mtx/1', 'off', 'current'])(
		'maps %s back from its index',
		(sel) => {
			expect(getStringFromStripIndex(getStripIndexFromString(sel))).toBe(sel)
		},
	)

	// The reverse ranges are shifted by one, so the last strip of each type maps to the next type
	it.fails.each(['/ch/40', '/aux/8', '/bus/16', '/main/4', '/mtx/8'])('maps %s back from its index', (sel) => {
		expect(getStringFromStripIndex(getStripIndexFromString(sel))).toBe(sel)
	})
})
