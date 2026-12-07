import { describe, expect, it } from 'vitest'
import { asIs, colorNumber, duration, gain, level, mutedWhenOff, pan, toNumber } from '../format.js'

describe('variable formatters', () => {
	it.each([
		[-3.456, -3.5],
		[0, 0],
		[10, 10],
		[-139.9, -139.9],
		[-140, '-oo'],
		[-144, '-oo'],
	])('shows the level %d as %s', (value, expected) => {
		expect(level(value)).toBe(expected)
	})

	it.each([
		[-33.6, -34],
		[12.4, 12],
		[0, 0],
	])('rounds the pan %d to %d', (value, expected) => {
		expect(pan(value)).toBe(expected)
	})

	it('rounds the gain to 0.1 dB', () => {
		expect(gain(12.34)).toBe(12.3)
	})

	it('numbers a colour from 1 like the console shows it', () => {
		expect(colorNumber(0)).toBe(1)
		expect(colorNumber(11)).toBe(12)
	})

	it('turns an on switch into a mute value', () => {
		expect(mutedWhenOff(1)).toBe(0)
		expect(mutedWhenOff(0)).toBe(1)
		expect(mutedWhenOff('1')).toBe(0)
	})

	it('reads a number from the console value', () => {
		expect(toNumber(2)).toBe(2)
		expect(toNumber('1')).toBe(1)
	})

	it('keeps names as text even when they look like numbers', () => {
		expect(asIs('007')).toBe('007')
		expect(asIs(1)).toBe(1)
	})
})

describe('duration', () => {
	it.each([
		['ss', '3725'],
		['mm:ss', '062:05'],
		['hh:mm:ss', '01:02:05'],
	] as const)('shows 3725 seconds as %s %s', (style, expected) => {
		expect(duration('s', style)(3725)).toBe(expected)
	})

	it.each([
		['ss', '61'],
		['mm:ss', '001:01'],
		['hh:mm:ss', '00:01:01'],
	] as const)('shows 61500 milliseconds as %s %s, dropping the part second', (style, expected) => {
		expect(duration('ms', style)(61500)).toBe(expected)
	})

	it('shows zero with every digit', () => {
		expect(duration('s', 'mm:ss')(0)).toBe('000:00')
		expect(duration('s', 'hh:mm:ss')(0)).toBe('00:00:00')
	})
})
