import type { MetaArgument } from 'osc'
import { NODE_TYPES, READ_ONLY_FLAG, UNITS, type NodeDefinition } from './node-definition.js'

export type { NodeDefinition, NodeType } from './node-definition.js'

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
	define: 0xdd,
	end: 0xde,
	definition: 0xdf,
} as const

/** Stands for the root in a definition request; the console gives the root's children this parent id. */
export const ROOT_ID = 0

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

/** The console answers with every leaf of the tree as hash and value, then one end token. */
export function encodeRootRead(): Buffer {
	return engineFrame([TOKEN.root, TOKEN.data])
}

const NAME_BASE = 0xc0

/** Names up to 16 bytes. The console answers like a read by id. */
export function encodeNameRead(path: string): Buffer {
	const names = path
		.split('/')
		.filter(Boolean)
		.map((name) => Buffer.from(name, 'latin1'))
	return engineFrame([TOKEN.root, ...names.flatMap((name) => [NAME_BASE + name.length - 1, ...name]), TOKEN.data])
}

/** The console answers with the definitions of the node's direct children and an end token. */
export function encodeDefinitionRequest(id: number): Buffer {
	return engineFrame(id === ROOT_ID ? [TOKEN.root, TOKEN.define] : [...hashToken(id), TOKEN.define])
}

/** @returns undefined for a record shorter than its type's fields */
export function decodeDefinition(raw: Buffer): NodeDefinition | undefined {
	let at = 0
	const int32 = (): number => ((at += 4), raw.readInt32BE(at - 4))
	const float = (): number => ((at += 4), raw.readFloatBE(at - 4))
	const word = (): number => ((at += 2), raw.readUInt16BE(at - 2))
	const text = (): string => {
		const length = raw.readUInt8(at)
		if (at + 1 + length > raw.length) throw new RangeError('string past the end of the record')
		at += 1 + length
		return raw.toString('latin1', at - length, at)
	}
	try {
		const head = { parent: int32(), id: int32(), index: word(), name: text(), longname: text() }
		const flags = word()
		const type = NODE_TYPES[(flags >> 4) & 0xf] ?? 'node'
		const definition: NodeDefinition = { ...head, type, readOnly: (flags & READ_ONLY_FLAG) !== 0 }
		const unit = UNITS[flags & 0xf]
		if (unit) definition.unit = unit
		switch (type) {
			case 'linf':
			case 'logf':
				Object.assign(definition, { min: float(), max: float(), steps: int32() })
				break
			case 'int':
				Object.assign(definition, { min: int32(), max: int32() })
				break
			case 'string':
				definition.maxLength = word()
				break
			case 'enum':
			case 'fenum':
				definition.items = Array.from({ length: word() }, () => ({
					item: type === 'enum' ? text() : float(),
					longitem: text(),
				}))
				break
		}
		return definition
	} catch {
		return undefined
	}
}

export type EngineMessage =
	| { kind: 'value'; id: number; value: MetaArgument }
	| { kind: 'definition'; definition: NodeDefinition }
	/** Closes the reply to one read or definition request. */
	| { kind: 'end' }

export interface EngineReader {
	/** A token or escape split across chunks completes on a later push. */
	push(chunk: Uint8Array): EngineMessage[]
}

/** Skips other channels and the tokens that carry no value, definition or end. */
export function createEngineReader(): EngineReader {
	let escaped = false
	let channel = -1
	let pending: number[] = []
	let node: number | undefined

	let at = 0
	const take = (all: number[]): number => {
		const bytes = { length: all.length - at, get: (i: number): number => all[at + i] }
		const b = bytes.get(0)
		const has = (n: number): boolean => bytes.length >= n
		const slice = (from: number, to: number): number[] => all.slice(at + from, at + to)
		const buf = (n: number): Buffer => Buffer.from(slice(1, 1 + n))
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
				const n = bytes.get(1) + 1
				return has(2 + n) ? value({ type: 's', value: Buffer.from(slice(2, 2 + n)).toString('latin1') }, 2 + n) : 0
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
			case TOKEN.end:
				found.push({ kind: 'end' })
				return 1
			case TOKEN.definition: {
				if (!has(3)) return 0
				let start = 3
				let n = buf(2).readUInt16BE(0)
				// WRP: a length word of 0 announces a 32-bit length
				if (n === 0) {
					if (!has(7)) return 0
					n = buf(6).readUInt32BE(2)
					start = 7
				}
				if (!has(start + n)) return 0
				const definition = decodeDefinition(Buffer.from(slice(start, start + n)))
				if (definition) found.push({ kind: 'definition', definition })
				return start + n
			}
			default:
				return 1
		}
	}

	let found: EngineMessage[] = []
	const value = (arg: MetaArgument, length: number): number => {
		if (node !== undefined) found.push({ kind: 'value', id: node, value: arg })
		return length
	}
	const navigate = (length: number): number => {
		node = undefined
		return length
	}

	const parse = (): void => {
		let length: number
		at = 0
		while (at < pending.length && (length = take(pending)) > 0) at += length
		pending = pending.slice(at)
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
