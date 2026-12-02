import { describe, expect, test } from 'vitest'
import { createMeterRequestParser, createMeterStore, resolveCollection, type MeterRef } from '../meters.ts'

const hex = (text: string): Buffer => Buffer.from(text, 'hex')
const words = (packet: Buffer): number[] =>
	Array.from({ length: (packet.length - 4) / 2 }, (_, i) => packet.readInt16BE(4 + i * 2))

const CH_V2 = 0xab
const SILENT = -32768

describe('createMeterRequestParser', () => {
	// WRP V3.0.5-1 p.86: channel strips 1, 2 and 9, and fx 5.
	test('reads the example collection', () => {
		expect(createMeterRequestParser().push(hex('dca0000108a604de'))).toEqual([
			{
				kind: 'collection',
				meters: [
					{ token: 0xa0, index: 0 },
					{ token: 0xa0, index: 1 },
					{ token: 0xa0, index: 8 },
					{ token: 0xa6, index: 4 },
				],
			},
		])
	})

	// WRP V3.0.5-1 p.87: port 0x3737, then report id 2 for channel 2, then a renewal.
	test('reads the example sequence', () => {
		const parser = createMeterRequestParser()
		expect([
			...parser.push(hex('d33737')),
			...parser.push(hex('d400000002dca001de')),
			...parser.push(hex('d400000002')),
		]).toEqual([
			{ kind: 'port', port: 0x3737 },
			{ kind: 'id', id: 2 },
			{ kind: 'collection', meters: [{ token: 0xa0, index: 1 }] },
			{ kind: 'id', id: 2 },
		])
	})

	test('gives the same result when fed one byte at a time', () => {
		const stream = hex('d3c000d4dfdfdfdfdcab0001a9aa27de')
		const whole = createMeterRequestParser().push(stream)
		const parser = createMeterRequestParser()
		const split = [...stream].flatMap((byte) => parser.push(Uint8Array.of(byte)))
		expect(split).toEqual(whole)
		expect(whole).toEqual([
			{ kind: 'port', port: 0xc000 },
			{ kind: 'id', id: 0xdfdfdfdf },
			// An index after a type without one: reported as it comes, before the collection ends.
			{ kind: 'unknown', byte: 0x27 },
			{
				kind: 'collection',
				meters: [
					{ token: CH_V2, index: 0 },
					{ token: CH_V2, index: 1 },
					{ token: 0xa9, index: 0 },
					{ token: 0xaa, index: 0 },
				],
			},
		])
	})

	test('reports bytes it does not know and goes on', () => {
		expect(createMeterRequestParser().push(hex('e0dc05ab01de'))).toEqual([
			{ kind: 'unknown', byte: 0xe0 },
			{ kind: 'unknown', byte: 0x05 },
			{ kind: 'collection', meters: [{ token: CH_V2, index: 1 }] },
		])
	})
})

describe('resolveCollection', () => {
	test('summarises the request and keeps every meter the Emulator answers', () => {
		const meters: MeterRef[] = [0, 1, 2, 8].map((index) => ({ token: CH_V2, index }))
		meters.push({ token: 0xa6, index: 4 }, { token: 0xa9, index: 0 })

		expect(resolveCollection(meters)).toEqual({ answered: meters, summary: 'chV2 1-3,9, fx 5, mon', ignored: false })
	})

	test('drops device meters and indexes past the last strip', () => {
		const { answered, ignored } = resolveCollection([
			{ token: 0xa7, index: 0 },
			{ token: CH_V2, index: 40 },
			{ token: CH_V2, index: 39 },
		])

		expect(answered).toEqual([{ token: CH_V2, index: 39 }])
		expect(ignored).toBe(true)
	})
})

describe('createMeterStore', () => {
	test('starts silent, with the id in front of 11 Channel V2 words per channel', () => {
		const packet = createMeterStore().packet(0x01020304, [{ token: CH_V2, index: 0 }])

		expect(packet.readUInt32BE(0)).toBe(0x01020304)
		expect(words(packet)).toEqual([SILENT, SILENT, SILENT, SILENT, SILENT, 0, 0, SILENT, 0, 0, 0])
	})

	test('a level in dB sets the inputs and outputs in 1/256 dB, also on Channel V1', () => {
		const store = createMeterStore()
		store.set('ch', 2, -10)

		const v2 = words(store.packet(1, [{ token: CH_V2, index: 1 }]))
		const v1 = words(store.packet(1, [{ token: 0xa0, index: 1 }]))
		expect(v2.slice(0, 4)).toEqual([-2560, -2560, -2560, -2560])
		expect(v1).toEqual([-2560, -2560, -2560, -2560, SILENT, 0, SILENT, 0])
	})

	test('named words take dB, flags as is and fx band reduction in 6/2048 dB', () => {
		const store = createMeterStore()
		store.set('ch', 1, { outputLeft: -6.5, gateLed: 1, dynGain: -3, automixGain: -Infinity })
		store.set('fx', 5, { state1: -6 })

		expect(words(store.packet(1, [{ token: CH_V2, index: 0 }]))).toEqual([
			SILENT,
			SILENT,
			-1664,
			SILENT,
			SILENT,
			0,
			1,
			SILENT,
			-768,
			0,
			SILENT,
		])
		expect(words(store.packet(1, [{ token: 0xa6, index: 4 }]))[4]).toBe(-2048)
	})

	test('words follow the request order across strip types', () => {
		const store = createMeterStore()
		store.set('dca', 1, 0)
		store.set('ch', 1, 3)

		expect(
			words(
				store.packet(7, [
					{ token: 0xa5, index: 0 },
					{ token: CH_V2, index: 0 },
				]),
			).slice(0, 6),
		).toEqual([0, 0, 0, 0, 768, 768])
	})

	test('noise lowers levels by up to 3 dB and leaves silence alone', () => {
		const store = createMeterStore(() => 1)
		store.set('ch', 1, { inputLeft: -10 })
		store.noise(true)

		expect(words(store.packet(1, [{ token: CH_V2, index: 0 }])).slice(0, 2)).toEqual([-3328, SILENT])
	})

	test('reset returns every word to silence', () => {
		const store = createMeterStore()
		store.set('ch', 1, -10)
		store.reset()

		expect(words(store.packet(1, [{ token: CH_V2, index: 0 }]))[0]).toBe(SILENT)
	})

	test.each<[Parameters<ReturnType<typeof createMeterStore>['set']>, string]>([
		[['ch', 41, 0], 'ch meters go from 1 to 40'],
		[['dca', 1, { inputLeft: 0 }], 'dca has no meter inputLeft'],
		[['ch', 1, { outputLeft: Number.NaN }], 'outputLeft needs a number'],
	])('set(%j) throws', (args, message) => {
		expect(() => createMeterStore().set(...args)).toThrow(message)
	})
})
