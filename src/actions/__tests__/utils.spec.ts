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
		['/ch/01', 1],
		['/ch/41', 0],
		['/aux/9', 0],
		['/ch/0', 0],
	])('maps %s to strip index %i', (sel, index) => {
		expect(getStripIndexFromString(sel)).toBe(index)
	})

	it.each([
		[33, '/ch/33'],
		[40, '/ch/40'],
		[41, '/aux/1'],
		[48, '/aux/8'],
		[64, '/bus/16'],
		[68, '/main/4'],
		[72, '/mtx/4'],
		[76, '/mtx/8'],
		[0, 'off'],
		[-1, 'current'],
	])('maps strip index %i to %s', (index, sel) => {
		expect(getStringFromStripIndex(index)).toBe(sel)
	})

	it.each([77, -2])('maps out-of-range strip index %i to an empty string', (index) => {
		expect(getStringFromStripIndex(index)).toBe('')
	})

	const strips = [
		...Array.from({ length: 40 }, (_, i) => `/ch/${i + 1}`),
		...Array.from({ length: 8 }, (_, i) => `/aux/${i + 1}`),
		...Array.from({ length: 16 }, (_, i) => `/bus/${i + 1}`),
		...Array.from({ length: 4 }, (_, i) => `/main/${i + 1}`),
		...Array.from({ length: 8 }, (_, i) => `/mtx/${i + 1}`),
	]

	it('numbers the 76 strips 1 to 76 in order', () => {
		expect(strips.map(getStripIndexFromString)).toEqual(Array.from({ length: 76 }, (_, i) => i + 1))
	})

	it.each([...strips, 'off', 'current'])('maps %s back from its index', (sel) => {
		expect(getStringFromStripIndex(getStripIndexFromString(sel))).toBe(sel)
	})
})
