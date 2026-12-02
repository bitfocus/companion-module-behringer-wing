import dgram from 'node:dgram'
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
