import type { MetaArgument } from 'osc'

export const ESCAPE = 0xdf
const ESCAPED = 0xde
const CHANNEL_BASE = 0xd0
const CHANNEL_COUNT = 14
export const ENGINE_CHANNEL = 1

const TOKEN = {
	emptyString: 0xd0,
	longString: 0xd1,
	wordIndex: 0xd2,
	int16: 0xd3,
	int32: 0xd4,
	float: 0xd5,
	rawFloat: 0xd6,
	hash: 0xd7,
	click: 0xd8,
	step: 0xd9,
	root: 0xda,
	up: 0xdb,
	data: 0xdc,
	definition: 0xdf,
} as const

/** Escapes data bytes: the console reads a lone 0xdf as the start of a channel switch. */
export function escape(bytes: readonly number[]): number[] {
	return bytes.flatMap((b) => (b === ESCAPE ? [ESCAPE, ESCAPED] : [b]))
}

export const ENGINE_SELECT: readonly number[] = [ESCAPE, CHANNEL_BASE + ENGINE_CHANNEL]

function engineFrame(bytes: number[]): Buffer {
	return Buffer.from([...ENGINE_SELECT, ...escape(bytes)])
}

function hashToken(id: number): number[] {
	const bytes = Buffer.alloc(5)
	bytes[0] = TOKEN.hash
	bytes.writeInt32BE(id, 1)
	return [...bytes]
}

function valueToken(arg: MetaArgument): number[] | undefined {
	switch (arg.type) {
		case 'f': {
			const bytes = Buffer.alloc(5)
			bytes[0] = TOKEN.float
			bytes.writeFloatBE(arg.value, 1)
			return [...bytes]
		}
		case 'i': {
			const n = arg.value
			// The OSC toggle value `-1` is ignored by the console over the native protocol, where a click toggles.
			if (n === -1) return [TOKEN.click]
			if (n >= 0 && n <= 0x3f) return [n]
			const bytes = Buffer.alloc(5)
			bytes[0] = TOKEN.int32
			bytes.writeInt32BE(n, 1)
			return [...bytes]
		}
		case 's': {
			const text = [...Buffer.from(arg.value, 'latin1')].slice(0, 256)
			if (text.length === 0) return [TOKEN.emptyString]
			if (text.length <= 64) return [0x80 + text.length - 1, ...text]
			return [TOKEN.longString, text.length - 1, ...text]
		}
		default:
			return undefined
	}
}

/** @returns undefined for an argument type the native protocol has no token for */
export function encodeNodeSet(id: number, arg: MetaArgument): Buffer | undefined {
	const value = valueToken(arg)
	return value && engineFrame([...hashToken(id), ...value])
}

/** The console answers with the node's hash, its value and an end token. */
export function encodeNodeRead(id: number): Buffer {
	return engineFrame([...hashToken(id), TOKEN.data])
}

export interface NodeValue {
	id: number
	value: MetaArgument
}

export interface EngineReader {
	/** A token or escape split across chunks completes on a later push. */
	push(chunk: Uint8Array): NodeValue[]
}

/** Reads the values on the engine channel and the node each belongs to; other channels and tokens are skipped. */
export function createEngineReader(): EngineReader {
	let escaped = false
	let channel = -1
	let pending: number[] = []
	let node: number | undefined

	const take = (bytes: number[]): number => {
		const b = bytes[0]
		const has = (n: number): boolean => bytes.length >= n
		const buf = (n: number): Buffer => Buffer.from(bytes.slice(1, 1 + n))
		if (b <= 0x3f) return value({ type: 'i', value: b }, 1)
		if (b <= 0x7f) return navigate(1)
		if (b <= 0xbf) {
			const n = b - 0x7f
			return has(1 + n) ? value({ type: 's', value: buf(n).toString('latin1') }, 1 + n) : 0
		}
		if (b <= 0xcf) return has(1 + b - 0xbf) ? navigate(1 + b - 0xbf) : 0
		switch (b) {
			case TOKEN.emptyString:
				return value({ type: 's', value: '' }, 1)
			case TOKEN.longString: {
				if (!has(2)) return 0
				const n = bytes[1] + 1
				return has(2 + n)
					? value({ type: 's', value: Buffer.from(bytes.slice(2, 2 + n)).toString('latin1') }, 2 + n)
					: 0
			}
			case TOKEN.wordIndex:
				return has(3) ? navigate(3) : 0
			case TOKEN.int16:
				return has(3) ? value({ type: 'i', value: buf(2).readInt16BE(0) }, 3) : 0
			case TOKEN.int32:
				return has(5) ? value({ type: 'i', value: buf(4).readInt32BE(0) }, 5) : 0
			case TOKEN.float:
				return has(5) ? value({ type: 'f', value: buf(4).readFloatBE(0) }, 5) : 0
			case TOKEN.rawFloat:
				return has(5) ? 5 : 0
			case TOKEN.hash:
				if (!has(5)) return 0
				node = buf(4).readInt32BE(0)
				return 5
			case TOKEN.step:
				return has(2) ? 2 : 0
			case TOKEN.root:
			case TOKEN.up:
				return navigate(1)
			case TOKEN.definition: {
				if (!has(3)) return 0
				const n = Buffer.from(bytes.slice(1, 3)).readUInt16BE(0)
				return has(3 + n) ? 3 + n : 0
			}
			default:
				return 1
		}
	}

	let found: NodeValue[] = []
	const value = (arg: MetaArgument, length: number): number => {
		if (node !== undefined) found.push({ id: node, value: arg })
		return length
	}
	const navigate = (length: number): number => {
		node = undefined
		return length
	}

	const parse = (): void => {
		let length: number
		while (pending.length > 0 && (length = take(pending)) > 0) pending = pending.slice(length)
	}

	return {
		push: (chunk) => {
			found = []
			// Follows the console's receive routine, including its handling of `0xdf 0xdf`.
			for (const received of chunk) {
				if (received === ESCAPE && !escaped) {
					escaped = true
					continue
				}
				let byte = received
				if (escaped && byte !== ESCAPE) {
					escaped = false
					if (byte === ESCAPED) {
						byte = ESCAPE
					} else if (byte >= CHANNEL_BASE && byte < CHANNEL_BASE + CHANNEL_COUNT) {
						parse()
						channel = byte - CHANNEL_BASE
						continue
					} else if (channel === ENGINE_CHANNEL) {
						pending.push(ESCAPE)
					}
				}
				if (channel === ENGINE_CHANNEL) pending.push(byte)
			}
			parse()
			return found
		},
	}
}
