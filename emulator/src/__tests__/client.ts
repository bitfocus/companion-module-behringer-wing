import dgram from 'node:dgram'
import net from 'node:net'
import osc from 'osc'
import type { Emulator } from '../index.ts'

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
