import { describe, expect, it } from 'vitest'
import {
	METER_FLOOR_DB,
	encodeMeterRequest,
	encodePortDeclaration,
	encodeRenewal,
	meterFloorValues,
	meterValue,
	parseMeterPacket,
} from '../protocol.js'
import { buildMeterPlan, type MeterPlan } from '../plan.js'
import { getDeskModel } from '../../models/index.js'
import { WingModel } from '../../models/types.js'

const full = getDeskModel(WingModel.Full)
const hex = (buf: Buffer): string => buf.toString('hex')

describe('encodePortDeclaration', () => {
	it('matches the protocol example for port 0x3737', () => {
		expect(hex(encodePortDeclaration(0x3737))).toBe('dfd3d33737dfd1')
	})

	it.each([
		[0xdf10, 'dfd3d3dfde10dfd1'],
		[0x10df, 'dfd3d310dfdedfd1'],
	])('escapes a 0xdf byte in port %i', (port, expected) => {
		expect(hex(encodePortDeclaration(port))).toBe(expected)
	})
})

describe('encodeRenewal', () => {
	it('matches the protocol example for report id 2', () => {
		expect(hex(encodeRenewal(2))).toBe('dfd3d400000002dfd1')
	})

	it('escapes a 0xdf byte in the report id', () => {
		expect(hex(encodeRenewal(0x01df0203))).toBe('dfd3d401dfde0203dfd1')
	})
})

describe('encodeMeterRequest', () => {
	it('asks for channels 1 to 40 as channel V2 meters', () => {
		const plan = buildMeterPlan(['ch'], full)
		const body = Array.from({ length: 40 }, (_, i) => `ab${i.toString(16).padStart(2, '0')}`).join('')
		expect(hex(encodeMeterRequest(2, plan))).toBe(`dfd3d400000002dc${body}dedfd1`)
		expect(hex(encodeMeterRequest(2, plan))).toContain('dcab00')
		expect(hex(encodeMeterRequest(2, plan))).toMatch(/ab27dedfd1$/)
	})

	it('gives the types in plan order for a mixed plan', () => {
		const plan = buildMeterPlan(['main', 'aux'], { ...full, mains: 2, auxes: 1 })
		expect(hex(encodeMeterRequest(0x57494e47, plan))).toBe('dfd3d457494e47dcae00ae01ac00dedfd1')
	})

	it('escapes a 0xdf byte in the report id', () => {
		const plan = buildMeterPlan(['aux'], { ...full, auxes: 1 })
		expect(hex(encodeMeterRequest(0xdf000000, plan))).toBe('dfd3d4dfde000000dcac00dedfd1')
	})
})

/** A V2 block with the given input and output words and nonzero gate/dyn words. */
function block(words: [number, number, number, number]): Buffer {
	const buf = Buffer.alloc(22)
	words.forEach((w, i) => buf.writeInt16BE(w, i * 2))
	for (let i = 4; i < 11; i++) buf.writeInt16BE(0x1234, i * 2)
	return buf
}

function packet(id: number, blocks: Buffer[]): Buffer {
	const head = Buffer.alloc(4)
	head.writeUInt32BE(id)
	return Buffer.concat([head, ...blocks])
}

describe('parseMeterPacket', () => {
	const id = 0x57494e47
	const plan: MeterPlan = buildMeterPlan(['ch'], { ...full, channels: 3 })

	it('reads input and output words of each strip and skips the gate and dynamics words', () => {
		const buf = packet(id, [
			block([-256, -512, -768, -1024]),
			block([0, 128, -6 * 256, -12 * 256]),
			block([256, 256, 256, 256]),
		])
		expect(parseMeterPacket(buf, id, plan)).toEqual([-1, -2, -3, -4, 0, 0.5, -6, -12, 1, 1, 1, 1])
	})

	it('reads 0x8000 as -128 dB', () => {
		const silent = Buffer.alloc(22, 0)
		for (let i = 0; i < 4; i++) silent.writeUInt16BE(0x8000, i * 2)
		const values = parseMeterPacket(packet(id, [silent, silent, silent]), id, plan)
		expect(values?.slice(0, 4)).toEqual([-128, -128, -128, -128])
	})

	it('drops a packet with another report id', () => {
		expect(
			parseMeterPacket(packet(id + 1, [block([0, 0, 0, 0]), block([0, 0, 0, 0]), block([0, 0, 0, 0])]), id, plan),
		).toBeUndefined()
	})

	it('drops a packet shorter than the plan', () => {
		expect(parseMeterPacket(packet(id, [block([0, 0, 0, 0]), block([0, 0, 0, 0])]), id, plan)).toBeUndefined()
		expect(parseMeterPacket(Buffer.alloc(2), id, plan)).toBeUndefined()
	})

	it('reads the blocks of a mixed plan in plan order', () => {
		const mixed = buildMeterPlan(['aux', 'bus', 'main', 'mtx'], { ...full, auxes: 1, busses: 1, mains: 1, matrices: 1 })
		const buf = packet(id, [
			block([-256, -256, -256, -256]),
			block([-512, -512, -512, -512]),
			block([-768, -768, -768, -768]),
			block([-1024, -1024, -1024, -1024]),
		])
		const values = parseMeterPacket(buf, id, mixed)
		expect(mixed.variableIds.map((v, i) => [v, values?.[i]]).filter(([v]) => String(v).endsWith('out_l'))).toEqual([
			['aux1_meter_out_l', -1],
			['bus1_meter_out_l', -2],
			['main1_meter_out_l', -3],
			['mtx1_meter_out_l', -4],
		])
	})

	it('parses a longer packet up to the plan length', () => {
		const blocks = [block([0, 0, 0, 0]), block([0, 0, 0, 0]), block([0, 0, 0, 0]), block([256, 256, 256, 256])]
		expect(parseMeterPacket(packet(id, blocks), id, plan)).toHaveLength(12)
	})
})

describe('meterValue', () => {
	it.each([
		[-6.2, -6],
		[-6.3, -6.5],
		[0.24, 0],
		[-89.4, -89.5],
		[-90, -90],
		[-128, -90],
		[-200, -90],
	])('rounds %f dB to %f', (db, expected) => {
		expect(meterValue(db)).toBe(expected)
	})

	it('floors at -90 dB', () => {
		expect(METER_FLOOR_DB).toBe(-90)
	})
})

describe('meterFloorValues', () => {
	it('sets every variable of the plan to the floor', () => {
		const plan = buildMeterPlan(['main'], full)
		const values = meterFloorValues(plan)
		expect(Object.keys(values)).toEqual(plan.variableIds)
		expect(new Set(Object.values(values))).toEqual(new Set([-90]))
	})
})
