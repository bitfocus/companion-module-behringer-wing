import dgram from 'node:dgram'
import net from 'node:net'
import osc from 'osc'
import type { Emulator } from '../index.ts'
import { ENGINE_CHANNEL } from '../native-engine.ts'
import { createNativeDecoder, encodeNative } from '../native.ts'

export interface ReceivedMessage {
	address: string
	args: osc.MetaArgument[]
}

/** A bare OSC client over UDP, standing in for the module or a Rival. */
export interface TestClient {
	port: number
	send(address: string, ...args: osc.MetaArgument[]): void
	sendRaw(data: Uint8Array): void
	/** Resolves with the next message received, or rejects if none arrives in time. */
	next(timeout?: number): Promise<ReceivedMessage>
	/** Resolves once no message has arrived for `ms`, with everything received meanwhile. */
	quiet(ms?: number): Promise<ReceivedMessage[]>
	close(): Promise<void>
}

export async function connectClient(emulatorPort: number): Promise<TestClient> {
	const socket = dgram.createSocket('udp4')
	const inbox: ReceivedMessage[] = []
	let waiter: ((msg: ReceivedMessage) => void) | undefined

	socket.on('message', (data) => {
		const msg = osc.readPacket(data, { metadata: true }) as ReceivedMessage
		if (waiter) {
			const w = waiter
			waiter = undefined
			w(msg)
		} else {
			inbox.push(msg)
		}
	})
	await new Promise<void>((resolve) => socket.bind(0, '127.0.0.1', resolve))

	const sendRaw = (data: Uint8Array): void => {
		socket.send(data, emulatorPort, '127.0.0.1')
	}

	return {
		port: socket.address().port,
		send: (address, ...args) => sendRaw(osc.writePacket({ address, args }, { metadata: true })),
		sendRaw,
		next: async (timeout = 500) => {
			const queued = inbox.shift()
			if (queued) return queued
			return new Promise((resolve, reject) => {
				const timer = setTimeout(() => {
					waiter = undefined
					reject(new Error('no message received'))
				}, timeout)
				waiter = (msg) => {
					clearTimeout(timer)
					resolve(msg)
				}
			})
		},
		quiet: async (ms = 100) => {
			await new Promise((resolve) => setTimeout(resolve, ms))
			return inbox.splice(0)
		},
		close: async () => new Promise<void>((resolve) => socket.close(() => resolve())),
	}
}

/** Sends a message from `client` and resolves once `emulator` has acted on it, for checks on its state right after. */
export async function sendApplied(
	emulator: Emulator,
	client: TestClient,
	address: string,
	...args: osc.MetaArgument[]
): Promise<void> {
	const applied = emulator.waitFor({ address, direction: 'in' }, { newOnly: true })
	client.send(address, ...args)
	await applied
}

/** A native-protocol meter client: a TCP connection for requests and a UDP socket for the reports. */
export interface MeterClient {
	udpPort: number
	/** Writes bytes to the TCP connection as they are, already framed and escaped. */
	write(data: Uint8Array): void
	/** Every UDP packet received so far, oldest first; tests may empty it. */
	packets: Buffer[]
	/** Lets socket traffic through until `count` packets are in `packets`; throws if they never come. */
	received(count: number): Promise<void>
	/** Resolves when the Emulator closes the TCP connection. */
	closed: Promise<void>
	close(): Promise<void>
}

export async function connectMeterClient(nativePort: number): Promise<MeterClient> {
	const udp = dgram.createSocket('udp4')
	const packets: Buffer[] = []
	udp.on('message', (data) => packets.push(data))
	await new Promise<void>((resolve) => udp.bind(0, '127.0.0.1', resolve))
	const tcp = net.createConnection({ host: '127.0.0.1', port: nativePort })
	tcp.on('error', () => undefined)
	await new Promise<void>((resolve, reject) => {
		tcp.once('connect', resolve)
		tcp.once('error', reject)
	})
	const closed = new Promise<void>((resolve) => tcp.once('close', () => resolve()))

	return {
		udpPort: udp.address().port,
		write: (data) => tcp.write(data),
		packets,
		received: async (count) => {
			for (let turn = 0; turn < 2000; turn++) {
				if (packets.length >= count) return
				await new Promise((resolve) => setImmediate(resolve))
			}
			throw new Error(`Only ${packets.length} of ${count} meter packets arrived`)
		},
		closed,
		close: async () => {
			tcp.destroy()
			await new Promise<void>((resolve) => udp.close(() => resolve()))
		},
	}
}

/** A native-protocol client that only reads: the bytes the Emulator sends on each channel, unescaped. */
export interface NativeClient {
	/** Writes bytes to the TCP connection as they are, already framed and escaped. */
	write(data: Uint8Array): void
	/** Everything received on `channel` so far, oldest first. */
	received(channel: number): Buffer
	/** Resolves when the Emulator closes the TCP connection. */
	closed: Promise<void>
	close(): void
}

export async function connectNativeClient(nativePort: number): Promise<NativeClient> {
	const tcp = net.createConnection({ host: '127.0.0.1', port: nativePort })
	tcp.on('error', () => undefined)
	await new Promise<void>((resolve, reject) => {
		tcp.once('connect', resolve)
		tcp.once('error', reject)
	})
	const decoder = createNativeDecoder()
	const channels = new Map<number, Buffer>()
	tcp.on('data', (chunk: Buffer) => {
		for (const { channel, data } of decoder.push(chunk)) {
			channels.set(channel, Buffer.concat([channels.get(channel) ?? Buffer.alloc(0), data]))
		}
	})
	const closed = new Promise<void>((resolve) => tcp.once('close', () => resolve()))
	const received = (channel: number): Buffer => channels.get(channel) ?? Buffer.alloc(0)

	return {
		write: (data) => tcp.write(data),
		received,
		closed,
		close: () => tcp.destroy(),
	}
}

/** Sends a first engine frame, an end token the Emulator ignores, and resolves once it arrived, so change events flow. */
export async function greet(emulator: Emulator, client: NativeClient): Promise<void> {
	const heard = emulator.waitFor({ address: 'native:token' }, { newOnly: true })
	client.write(Uint8Array.of(0xdf, 0xd1, 0xde))
	await heard
}

export interface DefinitionRecord {
	kind: 'definition'
	parent: number
	id: number
	index: number
	name: string
	flags: number
	data: Buffer
}
export type EngineItem = DefinitionRecord | { kind: 'event'; id: number; value: number | string } | { kind: 'end' }

export function parseEngine(bytes: Buffer): EngineItem[] {
	const items: EngineItem[] = []
	let i = 0
	while (i < bytes.length) {
		const token = bytes[i++]
		if (token === 0xde) {
			items.push({ kind: 'end' })
		} else if (token === 0xdf) {
			const length = bytes.readUInt16BE(i)
			const body = bytes.subarray(i + 2, i + 2 + length)
			i += 2 + length
			const nameLength = body[10]
			const longNameLength = body[11 + nameLength]
			const flagsAt = 12 + nameLength + longNameLength
			items.push({
				kind: 'definition',
				parent: body.readUInt32BE(0),
				id: body.readUInt32BE(4),
				index: body.readUInt16BE(8),
				name: body.subarray(11, 11 + nameLength).toString('latin1'),
				flags: body.readUInt16BE(flagsAt),
				data: body.subarray(flagsAt + 2),
			})
		} else if (token === 0xd7) {
			const id = bytes.readUInt32BE(i)
			const value = bytes[i + 4]
			if (value <= 0x3f) {
				items.push({ kind: 'event', id, value })
				i += 5
			} else if (value === 0xd3) {
				items.push({ kind: 'event', id, value: bytes.readInt16BE(i + 5) })
				i += 7
			} else if (value === 0xd5) {
				items.push({ kind: 'event', id, value: bytes.readFloatBE(i + 5) })
				i += 9
			} else if (value === 0xd0) {
				items.push({ kind: 'event', id, value: '' })
				i += 5
			} else if (value >= 0x80 && value <= 0xbf) {
				const length = value - 0x80 + 1
				items.push({ kind: 'event', id, value: bytes.subarray(i + 5, i + 5 + length).toString('latin1') })
				i += 5 + length
			} else {
				throw new Error(`Unexpected value token ${value.toString(16)}`)
			}
		} else {
			throw new Error(`Unexpected token ${token.toString(16)} at ${i - 1}`)
		}
	}
	return items
}

export async function request(client: NativeClient, ...bytes: number[]): Promise<EngineItem[]> {
	const before = client.received(ENGINE_CHANNEL).length
	client.write(encodeNative(ENGINE_CHANNEL, Uint8Array.from(bytes)))
	return answer(client, before)
}

export async function answer(client: NativeClient, before: number): Promise<EngineItem[]> {
	for (let turn = 0; turn < 2000; turn++) {
		const received = client.received(ENGINE_CHANNEL).subarray(before)
		// A record split across TCP chunks does not parse yet.
		const items = received.length > 0 && received.at(-1) === 0xde ? tryParse(received) : undefined
		if (items?.at(-1)?.kind === 'end') return items
		await new Promise((resolve) => setImmediate(resolve))
	}
	throw new Error('The definition request was not answered')
}

export function tryParse(bytes: Buffer): EngineItem[] | undefined {
	try {
		return parseEngine(bytes)
	} catch {
		return undefined
	}
}

export const definitions = (items: EngineItem[]): DefinitionRecord[] =>
	items.filter((item): item is DefinitionRecord => item.kind === 'definition')
