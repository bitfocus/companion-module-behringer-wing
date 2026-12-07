import { METER_BLOCK_BYTES, METER_HEADER_BYTES, METER_WORDS, type MeterPlan } from './plan.js'

/** Report id "WING". */
export const METER_REPORT_ID = 0x57494e47

/** Levels at or below this are reported as this. */
export const METER_FLOOR_DB = -90

const ESCAPE = 0xdf
const ESCAPED = 0xde
const AUDIO_ENGINE = [ESCAPE, 0xd1]
const METER_CHANNEL = [ESCAPE, 0xd3]
const PORT_DECLARATION = 0xd3
const REPORT = 0xd4
const COLLECTION_START = 0xdc
const COLLECTION_END = 0xde

/** Escapes data bytes: the console reads a lone 0xdf as the start of a channel switch. */
function escape(bytes: readonly number[]): number[] {
	return bytes.flatMap((b) => (b === ESCAPE ? [ESCAPE, ESCAPED] : [b]))
}

function idBytes(id: number): number[] {
	return escape([(id >>> 24) & 0xff, (id >>> 16) & 0xff, (id >>> 8) & 0xff, id & 0xff])
}

/** Tells the console which UDP port to send meter packets to. */
export function encodePortDeclaration(port: number): Buffer {
	return Buffer.from([
		...METER_CHANNEL,
		PORT_DECLARATION,
		...escape([(port >> 8) & 0xff, port & 0xff]),
		...AUDIO_ENGINE,
	])
}

/** Asks for the plan's meters under report `id`, replacing any collection under that id. */
export function encodeMeterRequest(id: number, plan: MeterPlan): Buffer {
	return Buffer.from([
		...METER_CHANNEL,
		REPORT,
		...idBytes(id),
		COLLECTION_START,
		...plan.requestBody,
		COLLECTION_END,
		...AUDIO_ENGINE,
	])
}

/** Keeps report `id` alive; the console stops it 5 s after the last request or renewal. */
export function encodeRenewal(id: number): Buffer {
	return Buffer.from([...METER_CHANNEL, REPORT, ...idBytes(id), ...AUDIO_ENGINE])
}

/**
 * Reads the input and output levels from a meter packet.
 * @returns dB values in `plan.variableIds` order, or undefined when the packet has another report id or is too short
 *   for the plan. Bytes past the plan's length are ignored.
 */
export function parseMeterPacket(buf: Buffer, id: number, plan: MeterPlan): number[] | undefined {
	if (buf.length < plan.packetLength || buf.readUInt32BE(0) !== id) return undefined
	const values: number[] = []
	for (let s = 0; s < plan.strips.length; s++) {
		const offset = METER_HEADER_BYTES + s * METER_BLOCK_BYTES
		for (let w = 0; w < METER_WORDS.length; w++) values.push(buf.readInt16BE(offset + w * 2) / 256)
	}
	return values
}

/** Every meter variable of `plan` at the floor, as shown while no Meter Stream delivers. */
export function meterFloorValues(plan: MeterPlan): Record<string, number> {
	return Object.fromEntries(plan.variableIds.map((id) => [id, METER_FLOOR_DB]))
}

/** A level as variables hold it: rounded to 0.5 dB, which also hides noise, and floored. */
export function meterValue(db: number): number {
	// `+ 0` turns -0 into 0
	return Math.max(METER_FLOOR_DB, Math.round(db * 2) / 2) + 0
}
