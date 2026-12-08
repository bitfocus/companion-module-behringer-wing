import type osc from 'osc'
import type { Problem } from './log.ts'
import { encodeDefinition, type NativeDefinition } from '../../schema/native-definitions.ts'
import { hex } from '../../src/native/node-definition.ts'
import type { NativeTree } from './native-tree.ts'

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
	| { kind: 'step'; byte: number; steps: number }
	/** A raw float or an end: tokens this Emulator does not act on. */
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
				return argument(1, (bytes) => ({ kind: 'step', byte, steps: bytes.readInt8(0) }))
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
export function createEngineSession(tree: NativeTree, values: EngineValues): EngineSession {
	let current = '/'
	// Set after an unknown id: the console answers the next read with a bare end token.
	let lost = false
	const join = (parent: string, name: string): string => (parent === '/' ? `/${name}` : `${parent}/${name}`)
	const exists = (path: string): boolean => path === '/' || tree.lookup(path) !== undefined
	const select = (path: string | undefined, label: string): { note?: EngineNote } => {
		if (path !== undefined && exists(path)) {
			current = path
			lost = false
			return {}
		}
		lost = true
		return { note: { address: 'native:select', args: [{ type: 's', value: label }], problem: 'unknown' } }
	}
	/** The console sends a set's side effect on the `$` twin to the setter too, though not the set node itself. */
	const twinEvent = (path: string): Buffer[] => {
		const slash = path.lastIndexOf('/')
		if (path[slash + 1] === '$') return []
		const twin = `${path.slice(0, slash)}/$${path.slice(slash + 1)}`
		const value = tree.lookup(twin) && values.read(twin)
		return value ? [changeEvent(tree.idOf(twin), value)] : []
	}
	const leavesBelow = (path: string): string[] => {
		const children = tree.children(path)
		return children === undefined ? [path] : children.flatMap((child) => leavesBelow(child.path))
	}

	return {
		handle: (token) => {
			switch (token.kind) {
				case 'root':
					current = '/'
					lost = false
					return {}
				case 'up':
					current = current.lastIndexOf('/') > 0 ? current.slice(0, current.lastIndexOf('/')) : '/'
					return {}
				case 'name':
					return select(join(current, token.name), join(current, token.name))
				case 'index': {
					return select(tree.children(current)?.[token.index - 1]?.path, `${current} #${token.index}`)
				}
				case 'hash': {
					const path = tree.pathOf(token.id)
					const outcome = select(path, `#${hex(token.id)}`)
					return outcome.note ? outcome : { note: { address: 'native:select', args: [{ type: 's', value: current }] } }
				}
				case 'define': {
					const records = (tree.children(current) ?? []).map(definitionRecord)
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
					const end = Buffer.of(TOKEN.end)
					if (lost) return { reply: end, note: { address: 'native:read', args: [{ type: 's', value: '' }] } }
					const events = leavesBelow(current).flatMap((path) => {
						const value = values.read(path)
						return value ? [changeEvent(tree.idOf(path), value)] : []
					})
					const value = tree.children(current) === undefined ? values.read(current) : undefined
					return {
						reply: Buffer.concat([...events, end]),
						note: { address: 'native:read', args: [{ type: 's', value: current }, ...(value ? [value] : [])] },
					}
				}
				case 'value': {
					const held = values.read(current)
					if (!held) return ignoredToken(token.byte)
					const problem = values.set(current, token.value)
					// The console ignores a set of a read-only `$` node and tells only the setter what it still holds.
					const refused = sameValue(held, token.value) ? [] : [changeEvent(tree.idOf(current), held)]
					const echo = problem === 'read-only' ? refused : problem ? [] : twinEvent(current)
					return {
						...(echo.length > 0 && { reply: Buffer.concat(echo) }),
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
						...(!problem && {
							reply: Buffer.concat([changeEvent(tree.idOf(current), toggled), ...twinEvent(current)]),
						}),
						note: {
							address: 'native:set',
							args: [{ type: 's', value: current }, toggled],
							...(problem && { problem }),
						},
					}
				}
				case 'step': {
					const definition = tree.lookup(current)
					const held = values.read(current)
					const stepped = definition && held && step(definition, held, token.steps)
					if (!stepped) return ignoredToken(token.byte)
					const problem = values.set(current, stepped)
					const now = values.read(current)
					return {
						...(!problem &&
							now && { reply: Buffer.concat([changeEvent(tree.idOf(current), now), ...twinEvent(current)]) }),
						note: {
							address: 'native:set',
							args: [{ type: 's', value: current }, stepped],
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

function step(definition: NativeDefinition, held: osc.MetaArgument, steps: number): osc.MetaArgument | undefined {
	const { min = 0, max = 0, items } = definition
	const clamp = (n: number): number => Math.min(Math.max(n, min), max)
	switch (definition.type) {
		case 'int':
			return held.type === 'i' ? { type: 'i', value: clamp(held.value + steps) } : undefined
		case 'enum': {
			const names = (items ?? []).map(({ item }) => String(item))
			const at = names.indexOf(String(held.value))
			if (at < 0) return undefined
			return { type: 's', value: names[Math.min(Math.max(at + steps, 0), names.length - 1)] }
		}
		case 'linf':
		case 'logf': {
			if (held.type !== 'f' || !definition.steps || definition.steps < 2) return undefined
			const ratio = Math.log(max / min) / (definition.steps - 1)
			const value =
				definition.type === 'logf' && min > 0
					? held.value * Math.exp(steps * ratio)
					: held.value + (steps * (max - min)) / (definition.steps - 1)
			return { type: 'f', value: clamp(value) }
		}
		default:
			return undefined
	}
}

function sameValue(a: osc.MetaArgument, b: osc.MetaArgument): boolean {
	return 'value' in a && 'value' in b && String(a.value) === String(b.value)
}

function ignoredToken(byte: number): { note: EngineNote } {
	return { note: { address: 'native:token', args: [{ type: 'i', value: byte }], problem: 'ignored' } }
}

function definitionRecord(definition: NativeDefinition): Buffer {
	const body = encodeDefinition(definition)
	const length = Buffer.alloc(2)
	length.writeUInt16BE(body.length, 0)
	return Buffer.concat([Buffer.of(TOKEN.definition), length, body])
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
