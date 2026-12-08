import type osc from 'osc'
import type { Problem } from './log.ts'
import type { Definition } from './tree.ts'

/**
 * The native protocol's audio engine channel ("WING Remote Protocols" V3.0.5-1, pp. 82–85): node navigation, node
 * definitions, change events, and reads and sets of the selected leaf.
 */

/** The channel that carries engine tokens and change events; `0xdf 0xd1` selects it. */
export const ENGINE_CHANNEL = 1

const TOKEN = {
	int16: 0xd3,
	int32: 0xd4,
	float: 0xd5,
	hash: 0xd7,
	root: 0xda,
	up: 0xdb,
	data: 0xdc,
	define: 0xdd,
	end: 0xde,
	definition: 0xdf,
	emptyString: 0xd0,
	longString: 0xd1,
	wordIndex: 0xd2,
	rawFloat: 0xd6,
	click: 0xd8,
	step: 0xd9,
} as const

export type EngineToken =
	| { kind: 'root' | 'up' | 'define' }
	/** 1-based position among the current node's children. */
	| { kind: 'index'; index: number }
	| { kind: 'name'; name: string }
	| { kind: 'hash'; id: number }
	| { kind: 'value'; byte: number; value: osc.MetaArgument }
	| { kind: 'read'; byte: number }
	| { kind: 'click'; byte: number }
	/** A step, a raw float or an end: tokens this Emulator does not act on. */
	| { kind: 'ignored'; byte: number }
	| { kind: 'unknown'; byte: number }

export interface EngineParser {
	/** Parses unescaped engine-channel bytes; a token split across calls completes on a later one. */
	push(data: Uint8Array): EngineToken[]
}

interface Pending {
	need: number
	bytes: number[]
	finish(bytes: Buffer): EngineToken | Pending
}

const argument = (need: number, finish: (bytes: Buffer) => EngineToken | Pending): Pending => ({
	need,
	bytes: [],
	finish,
})

export function createEngineParser(): EngineParser {
	let pending: Pending | undefined

	const start = (byte: number): EngineToken | Pending => {
		const ignored: EngineToken = { kind: 'ignored', byte }
		const value = (arg: osc.MetaArgument): EngineToken => ({ kind: 'value', byte, value: arg })
		if (byte <= 0x3f) return value({ type: 'i', value: byte })
		if (byte <= 0x7f) return { kind: 'index', index: byte - 0x40 + 1 }
		if (byte <= 0xbf) return argument(byte - 0x80 + 1, (bytes) => value({ type: 's', value: bytes.toString('latin1') }))
		if (byte <= 0xcf) return argument(byte - 0xc0 + 1, (bytes) => ({ kind: 'name', name: bytes.toString('latin1') }))
		switch (byte) {
			case TOKEN.emptyString:
				return value({ type: 's', value: '' })
			case TOKEN.click:
				return { kind: 'click', byte }
			case TOKEN.longString:
				return argument(1, (length) =>
					argument(length[0] + 1, (bytes) => value({ type: 's', value: bytes.toString('latin1') })),
				)
			case TOKEN.wordIndex:
				return argument(2, (bytes) => ({ kind: 'index', index: bytes.readUInt16BE(0) + 1 }))
			case TOKEN.int16:
				return argument(2, (bytes) => value({ type: 'i', value: bytes.readInt16BE(0) }))
			case TOKEN.int32:
				return argument(4, (bytes) => value({ type: 'i', value: bytes.readInt32BE(0) }))
			case TOKEN.float:
				return argument(4, (bytes) => value({ type: 'f', value: bytes.readFloatBE(0) }))
			case TOKEN.rawFloat:
				return argument(4, () => ignored)
			case TOKEN.hash:
				return argument(4, (bytes) => ({ kind: 'hash', id: bytes.readUInt32BE(0) }))
			case TOKEN.step:
				return argument(1, () => ignored)
			case TOKEN.root:
				return { kind: 'root' }
			case TOKEN.up:
				return { kind: 'up' }
			case TOKEN.data:
				return { kind: 'read', byte }
			case TOKEN.end:
				return ignored
			case TOKEN.define:
				return { kind: 'define' }
			default:
				return { kind: 'unknown', byte }
		}
	}

	return {
		push: (data) => {
			const out: EngineToken[] = []
			for (const byte of data) {
				let next: EngineToken | Pending
				if (pending) {
					pending.bytes.push(byte)
					if (pending.bytes.length < pending.need) continue
					next = pending.finish(Buffer.from(pending.bytes))
				} else {
					next = start(byte)
				}
				if ('need' in next) {
					pending = next
				} else {
					pending = undefined
					out.push(next)
				}
			}
			return out
		},
	}
}

/**
 * Stable node ids by path. A console's ids come from a hash it does not publish, and mode children are missing from
 * every offline id list, so these are FNV-1a hashes of the path instead and match no console. Clients resolve them
 * through definition requests. The root is 0. `known` ids, such as the console's own from libwing, take precedence.
 */
export interface NodeIds {
	idOf(path: string): number
	/** Only for ids already handed out by `idOf`. */
	pathOf(id: number): string | undefined
}

export function createNodeIds(known: ReadonlyMap<string, number> = new Map()): NodeIds {
	const ids = new Map<string, number>([['/', 0]])
	const paths = new Map<number, string>([[0, '/']])
	for (const [path, id] of known) {
		ids.set(path, id >>> 0)
		paths.set(id >>> 0, path)
	}
	return {
		idOf: (path) => {
			const known = ids.get(path)
			if (known !== undefined) return known
			let id = fnv1a(path)
			// A collision takes the next free id, so ids stay unique within a run.
			while (paths.has(id)) id = (id + 1) >>> 0
			ids.set(path, id)
			paths.set(id, path)
			return id
		},
		pathOf: (id) => paths.get(id),
	}
}

function fnv1a(text: string): number {
	let hash = 0x811c9dc5
	for (const byte of Buffer.from(text, 'utf8')) {
		hash ^= byte
		hash = Math.imul(hash, 0x01000193) >>> 0
	}
	return hash
}

/** What the engine session needs from the tree, with mode children already shown or hidden. */
export interface EngineTree {
	/** The child names of a node, `/` being the root; undefined for a leaf or an unknown path. */
	children(path: string): string[] | undefined
	lookup(path: string): Definition | undefined
}

export interface EngineValues {
	/** The value of a leaf as a change event carries it; undefined for a node or an unknown path. */
	read(path: string): osc.MetaArgument | undefined
	/** Sets a leaf, as a native client's set; returns what went wrong, if anything. */
	set(path: string, value: osc.MetaArgument): Problem | undefined
}

export interface EngineNote {
	address: string
	args: osc.MetaArgument[]
	problem?: Problem
}

export interface EngineSession {
	/** Acts on one token; returns the bytes to send back on the engine channel and the line to log, if any. */
	handle(token: EngineToken): { reply?: Buffer; note?: EngineNote }
}

/** One connection's place in the tree, which navigation tokens move and a definition request describes. */
export function createEngineSession(tree: EngineTree, ids: NodeIds, values: EngineValues): EngineSession {
	let current = '/'
	const join = (parent: string, name: string): string => (parent === '/' ? `/${name}` : `${parent}/${name}`)
	const exists = (path: string): boolean => tree.children(path) !== undefined || tree.lookup(path) !== undefined
	const select = (path: string | undefined, label: string): { note?: EngineNote } => {
		if (path !== undefined && exists(path)) {
			current = path
			return {}
		}
		return { note: { address: 'native:select', args: [{ type: 's', value: label }], problem: 'unknown' } }
	}

	return {
		handle: (token) => {
			switch (token.kind) {
				case 'root':
					current = '/'
					return {}
				case 'up':
					current = current.lastIndexOf('/') > 0 ? current.slice(0, current.lastIndexOf('/')) : '/'
					return {}
				case 'name':
					return select(join(current, token.name), join(current, token.name))
				case 'index': {
					const name = tree.children(current)?.[token.index - 1]
					return select(name === undefined ? undefined : join(current, name), `${current} #${token.index}`)
				}
				case 'hash': {
					const path = ids.pathOf(token.id)
					const outcome = select(path, `#${token.id.toString(16).padStart(8, '0')}`)
					return outcome.note ? outcome : { note: { address: 'native:select', args: [{ type: 's', value: current }] } }
				}
				case 'define': {
					const names = tree.children(current) ?? []
					const parent = ids.idOf(current)
					const records = names.map((name, i) => {
						const path = join(current, name)
						return definitionRecord(parent, ids.idOf(path), i + 1, name, tree.lookup(path))
					})
					return {
						reply: Buffer.concat([...records, Buffer.of(TOKEN.end)]),
						note: {
							address: 'native:define',
							args: [
								{ type: 's', value: current },
								{ type: 'i', value: records.length },
							],
						},
					}
				}
				case 'read': {
					const value = values.read(current)
					if (!value) return ignoredToken(token.byte)
					return {
						reply: Buffer.concat([changeEvent(ids.idOf(current), value), Buffer.of(TOKEN.end)]),
						note: { address: 'native:read', args: [{ type: 's', value: current }, value] },
					}
				}
				case 'value': {
					if (!values.read(current)) return ignoredToken(token.byte)
					const problem = values.set(current, token.value)
					return {
						note: {
							address: 'native:set',
							args: [{ type: 's', value: current }, token.value],
							...(problem && { problem }),
						},
					}
				}
				case 'click': {
					const value = values.read(current)
					if (tree.lookup(current)?.type !== 'int' || value?.type !== 'i') return ignoredToken(token.byte)
					const toggled: osc.MetaArgument = { type: 'i', value: value.value === 0 ? 1 : 0 }
					const problem = values.set(current, toggled)
					return {
						// A WING Compact sent a click's change back to the setter too, unlike a plain set's.
						...(!problem && { reply: changeEvent(ids.idOf(current), toggled) }),
						note: {
							address: 'native:set',
							args: [{ type: 's', value: current }, toggled],
							...(problem && { problem }),
						},
					}
				}
				case 'ignored':
				case 'unknown':
					return {
						note: {
							address: 'native:token',
							args: [{ type: 'i', value: token.byte }],
							problem: token.kind === 'ignored' ? 'ignored' : 'unknown',
						},
					}
			}
		},
	}
}

function ignoredToken(byte: number): { note: EngineNote } {
	return { note: { address: 'native:token', args: [{ type: 'i', value: byte }], problem: 'ignored' } }
}

const UNITS: Record<string, number> = { dB: 1, '%': 2, ms: 3, Hz: 4, meters: 5, s: 6, oct: 7 }
const READ_ONLY_FLAG = 1 << 9

/**
 * `0xdf len.w parent.l hash.l index.w name longname flags.w <type data>`. The schema keeps no long names, so the long
 * name repeats the name, and enum items stand for their long items.
 */
function definitionRecord(
	parent: number,
	id: number,
	index: number,
	name: string,
	definition: Definition | undefined,
): Buffer {
	const { type, data } = typeData(definition)
	const flags = (UNITS[definition?.unit ?? ''] ?? 0) | (type << 4) | (definition?.readOnly ? READ_ONLY_FLAG : 0)
	const head = Buffer.alloc(10)
	head.writeUInt32BE(parent >>> 0, 0)
	head.writeUInt32BE(id >>> 0, 4)
	head.writeUInt16BE(index, 8)
	const body = Buffer.concat([head, shortString(name), shortString(name), word(flags), data])
	return Buffer.concat([Buffer.of(TOKEN.definition), word(body.length), body])
}

function typeData(definition: Definition | undefined): { type: number; data: Buffer } {
	if (!definition) return { type: 0, data: Buffer.alloc(0) }
	switch (definition.type) {
		case 'float': {
			if (definition.scale === 'fader') return { type: 3, data: Buffer.alloc(0) }
			const data = Buffer.alloc(12)
			data.writeFloatBE(definition.min, 0)
			data.writeFloatBE(definition.max, 4)
			data.writeInt32BE(definition.steps ?? 0, 8)
			return { type: definition.scale === 'log' ? 2 : 1, data }
		}
		case 'int': {
			// In the terms a Get reports, as the console's definitions give them.
			const offset = definition.displayOffset ?? 0
			const data = Buffer.alloc(8)
			data.writeInt32BE(definition.min + offset, 0)
			data.writeInt32BE(definition.max + offset, 4)
			return { type: 4, data }
		}
		case 'enum':
			return {
				type: 5,
				data: Buffer.concat([
					word(definition.items.length),
					...definition.items.flatMap((item) => [shortString(item), shortString(item)]),
				]),
			}
		case 'string':
			return { type: 7, data: word(definition.maxLength ?? 0) }
	}
}

/** `0xd7 <id> <value>`: a change pushed to every native client. */
export function changeEvent(id: number, value: osc.MetaArgument): Buffer {
	const head = Buffer.alloc(5)
	head[0] = TOKEN.hash
	head.writeUInt32BE(id >>> 0, 1)
	return Buffer.concat([head, valueToken(value)])
}

/** The shortest token for the value, as libwing writes them. */
function valueToken(value: osc.MetaArgument): Buffer {
	switch (value.type) {
		case 'i': {
			const n = value.value
			if (n >= 0 && n <= 0x3f) return Buffer.of(n)
			if (n >= -0x8000 && n <= 0x7fff) {
				const data = Buffer.alloc(3)
				data[0] = TOKEN.int16
				data.writeInt16BE(n, 1)
				return data
			}
			const data = Buffer.alloc(5)
			data[0] = TOKEN.int32
			data.writeInt32BE(n, 1)
			return data
		}
		case 'f': {
			const data = Buffer.alloc(5)
			data[0] = TOKEN.float
			data.writeFloatBE(value.value, 1)
			return data
		}
		case 's': {
			const text = Buffer.from(value.value, 'latin1')
			if (text.length === 0) return Buffer.of(TOKEN.emptyString)
			if (text.length <= 64) return Buffer.concat([Buffer.of(0x80 + text.length - 1), text])
			return Buffer.concat([Buffer.of(TOKEN.longString, Math.min(text.length, 256) - 1), text.subarray(0, 256)])
		}
		default:
			throw new Error(`No native token for an argument of type ${value.type}`)
	}
}

function shortString(text: string): Buffer {
	const bytes = Buffer.from(text, 'latin1')
	return Buffer.concat([Buffer.of(bytes.length), bytes])
}

function word(n: number): Buffer {
	const data = Buffer.alloc(2)
	data.writeUInt16BE(n, 0)
	return data
}
