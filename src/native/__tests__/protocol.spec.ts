import { describe, expect, it } from 'vitest'
import {
	createEngineReader,
	encodeDefinitionRequest,
	encodeNameRead,
	encodeNodeRead,
	encodeNodeSet,
	encodeRootRead,
	ROOT_ID,
	type EngineMessage,
} from '../protocol.js'
import { CH40_EQ_DEFINITIONS } from './fixtures/ch40-eq-definitions.js'

const MUTE_40 = -345508572
const SOLO_40 = 662549927
const hex = (text: string): Buffer => Buffer.from(text, 'hex')
const values = (messages: EngineMessage[]) =>
	messages.flatMap((m) => (m.kind === 'value' ? [{ id: m.id, value: m.value }] : []))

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

	it('writes a definition request for a node and for the root', () => {
		expect(encodeDefinitionRequest(0x504d6d75).toString('hex')).toBe('dfd1d7504d6d75dd')
		expect(encodeDefinitionRequest(ROOT_ID).toString('hex')).toBe('dfd1dadd')
	})

	it('writes a read of the whole tree', () => {
		expect(encodeRootRead().toString('hex')).toBe('dfd1dadc')
	})

	it('writes a read of a node by its path', () => {
		const expected = [
			'dfd1da',
			'c6',
			Buffer.from('$syscfg').toString('hex'),
			'c8',
			Buffer.from('$firmware').toString('hex'),
			'dc',
		]
		expect(encodeNameRead('/$syscfg/$firmware').toString('hex')).toBe(expected.join(''))
	})
})

describe('createEngineReader', () => {
	it('reads a read reply and change events as the WING Compact sent them', () => {
		const reader = createEngineReader()
		expect(reader.push(hex('dfd1d7eb67f52400ded70316209301'))).toEqual([
			{ kind: 'value', id: MUTE_40, value: { type: 'i', value: 0 } },
			{ kind: 'end' },
			{ kind: 'value', id: 0x03162093, value: { type: 'i', value: 1 } },
		])
	})

	it('reads floats, and tokens split across chunks', () => {
		const reader = createEngineReader()
		expect(reader.push(hex('dfd1d727'))).toEqual([])
		expect(reader.push(hex('7db5a7d5c0'))).toEqual([])
		expect(values(reader.push(hex('c00000')))).toEqual([{ id: SOLO_40, value: { type: 'f', value: -6 } }])
	})

	it('unescapes 0xdf in a node id', () => {
		expect(values(createEngineReader().push(hex('dfd1d701dfde020301')))).toEqual([
			{ id: 0x01df0203, value: { type: 'i', value: 1 } },
		])
	})

	it('reads a root reply of 30,640 values in one chunk', () => {
		const pair = hex('d7eb67f52401')
		const reply = Buffer.concat([hex('dfd1'), ...Array.from({ length: 30_640 }, () => pair), hex('de')])
		const messages = createEngineReader().push(reply)
		expect(messages).toHaveLength(30_641)
		expect(messages.at(-1)).toEqual({ kind: 'end' })
	})

	it('skips other channels and values that follow no node id', () => {
		expect(values(createEngineReader().push(hex('dfd3d7eb67f52401dfd101dad7eb67f52401')))).toEqual([
			{ id: MUTE_40, value: { type: 'i', value: 1 } },
		])
	})
})

describe('definition replies', () => {
	const EQ_40 = 0x504d6d75
	const definitionsOf = (messages: EngineMessage[]) =>
		messages.flatMap((m) => (m.kind === 'definition' ? [m.definition] : []))

	it('decodes the dd reply of /ch/40/eq as the WING Compact sent it', () => {
		const messages = createEngineReader().push(hex(CH40_EQ_DEFINITIONS))
		const definitions = definitionsOf(messages)

		expect(definitions.map((d) => d.name)).toEqual(
			'on mdl mix $solo $solobd lg lf lq leq 1g 1f 1q 2g 2f 2q 3g 3f 3q 4g 4f 4q hg hf hq heq'.split(' '),
		)
		expect(messages.at(-1)).toEqual({ kind: 'end' })
		expect(definitions[0]).toEqual({
			parent: EQ_40,
			id: 0x3d84f32a,
			index: 0,
			name: 'on',
			longname: 'EQ',
			type: 'int',
			readOnly: false,
			min: 0,
			max: 1,
		})
		expect(definitions[1].items?.slice(0, 2)).toEqual([
			{ item: 'STD', longitem: 'WING EQ' },
			{ item: 'SOUL', longitem: 'SOUL ANALOGUE' },
		])
		expect(definitions[5]).toMatchObject({
			id: 0xe17fc360 | 0,
			index: 1,
			name: 'lg',
			type: 'linf',
			unit: 'dB',
			min: -15,
			max: 15,
			steps: 301,
		})
	})

	it('unescapes 0xdf in a definition id', () => {
		const twoF = definitionsOf(createEngineReader().push(hex(CH40_EQ_DEFINITIONS))).find((d) => d.name === '2f')
		expect(twoF).toMatchObject({
			id: 0x10d304df,
			index: 9,
			type: 'logf',
			unit: 'Hz',
			min: 20,
			max: 20000.001953125,
			steps: 961,
		})
	})

	it('reads the read-only flag, and a record split across chunks', () => {
		const record = 'df002bcf5072e22105bba0000004737461740653544154555302500004012d00024f4b0003455252000355504400de'
		const reader = createEngineReader()
		expect(reader.push(hex(`dfd1${record.slice(0, 30)}`))).toEqual([])
		expect(reader.push(hex(record.slice(30)))).toEqual([
			{
				kind: 'definition',
				definition: {
					parent: 0xcf5072e2 | 0,
					id: 0x2105bba0,
					index: 0,
					name: 'stat',
					longname: 'STATUS',
					type: 'enum',
					readOnly: true,
					items: [
						{ item: '-', longitem: '' },
						{ item: 'OK', longitem: '' },
						{ item: 'ERR', longitem: '' },
						{ item: 'UPD', longitem: '' },
					],
				},
			},
			{ kind: 'end' },
		])
	})
})
