import { describe, expect, test } from 'vitest'
import { createNativeDecoder, encodeNative } from '../native.ts'

const hex = (text: string): Buffer => Buffer.from(text, 'hex')
const decodeAll = (...chunks: string[]): { channel: number; data: string }[] => {
	const decoder = createNativeDecoder()
	const merged: { channel: number; data: string }[] = []
	for (const chunk of chunks) {
		for (const { channel, data } of decoder.push(hex(chunk))) {
			const last = merged.at(-1)
			if (last?.channel === channel) last.data += data.toString('hex')
			else merged.push({ channel, data: data.toString('hex') })
		}
	}
	return merged
}

// The examples are from "WING Remote Protocols" V3.0.5-1, p.83.
describe('encodeNative', () => {
	test.each([
		[0, 'd702dfaf0e02', 'dfd0d702dfaf0e02'],
		[1, 'd702dfdf0e02', 'dfd1d702dfdf0e02'],
		[0, 'd702dfd10e02', 'dfd0d702dfded10e02'],
	])('channel %i, %s is sent as %s', (channel, data, sent) => {
		expect(encodeNative(channel, hex(data)).toString('hex')).toBe(sent)
	})

	test('a trailing escape byte is closed', () => {
		expect(encodeNative(3, hex('d400000adf')).toString('hex')).toBe('dfd3d400000adfde')
	})
})

describe('createNativeDecoder', () => {
	test('unescapes 0xdf 0xde to 0xdf', () => {
		expect(decodeAll('dfd0', 'd702dfdeaf0e02')).toEqual([{ channel: 0, data: 'd702dfaf0e02' }])
	})

	test.each(['d702dfaf0e02', 'd702dfdf0e02', 'd702dfd10e02', 'dfdfdfdede', 'd4000000df'])(
		'reads back what encodeNative wrote for %s',
		(data) => {
			expect(decodeAll(encodeNative(3, hex(data)).toString('hex'))).toEqual([{ channel: 3, data }])
		},
	)

	test('switches channel on 0xdf 0xd<n>', () => {
		expect(decodeAll('dfd3d33737dfd1aabb')).toEqual([
			{ channel: 3, data: 'd33737' },
			{ channel: 1, data: 'aabb' },
		])
	})

	test('drops bytes before the first channel selection', () => {
		expect(decodeAll('0102dfd30304')).toEqual([{ channel: 3, data: '0304' }])
	})

	test('carries an escape split across chunks', () => {
		expect(decodeAll('df', 'd3', 'd4', '0000', '00df', 'de', 'df', 'd1', '01')).toEqual([
			{ channel: 3, data: 'd4000000df' },
			{ channel: 1, data: '01' },
		])
	})
})
