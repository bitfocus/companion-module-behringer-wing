import net from 'node:net'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { startEmulator, type Emulator } from '../index.ts'
import { encodeNative, METER_CHANNEL } from '../native.ts'
import { connectMeterClient, type MeterClient } from './client.ts'

let emulator: Emulator
const clients: MeterClient[] = []

beforeEach(async () => {
	vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] })
	emulator = await startEmulator()
})

afterEach(async () => {
	await Promise.all(clients.splice(0).map(async (client) => client.close()))
	await emulator.stop()
	vi.useRealTimers()
})

const meterBytes = (...bytes: number[]): Buffer => encodeNative(METER_CHANNEL, Uint8Array.from(bytes))
const idBytes = (id: number): number[] => [(id >>> 24) & 0xff, (id >>> 16) & 0xff, (id >>> 8) & 0xff, id & 0xff]

/** Writes bytes and resolves once the Emulator has logged `address` for them. */
async function sendLogged(client: MeterClient, data: Uint8Array, address: string): Promise<void> {
	const logged = emulator.waitFor({ address, direction: 'in' }, { newOnly: true })
	client.write(data)
	await logged
}

/** A client that declared its UDP port and asked for Channel V2 meters of `channels` (1-based) under `id`. */
async function subscribe(id: number, channels: number[]): Promise<MeterClient> {
	const client = await connectMeterClient(emulator.nativePort)
	clients.push(client)
	await sendLogged(client, meterBytes(0xd3, client.udpPort >> 8, client.udpPort & 0xff), 'meters:port')
	const collection = [0xdc, ...channels.flatMap((channel) => [0xab, channel - 1]), 0xde]
	await sendLogged(client, meterBytes(0xd4, ...idBytes(id), ...collection), 'meters:request')
	return client
}

async function renew(client: MeterClient, id: number): Promise<void> {
	await sendLogged(client, meterBytes(0xd4, ...idBytes(id)), 'meters:renew')
}

/** The dB of each Channel V2 word in a packet, channel after channel. */
const levels = (packet: Buffer): number[] =>
	Array.from({ length: (packet.length - 4) / 2 }, (_, i) => packet.readInt16BE(4 + i * 2) / 256)

/** Lets socket traffic through until no packet has arrived for a few event-loop turns. */
async function settle(client: MeterClient): Promise<void> {
	for (let quiet = 0, seen = client.packets.length; quiet < 20; quiet++) {
		await new Promise((resolve) => setImmediate(resolve))
		if (client.packets.length !== seen) {
			seen = client.packets.length
			quiet = 0
		}
	}
}

/**
 * Advances fake time and returns how many packets the client got for that time alone.
 * Steps through the time so each burst fits the socket's receive buffer; the Linux default
 * drops datagrams beyond about 220 queued.
 */
async function packetsIn(client: MeterClient, ms: number): Promise<number> {
	await settle(client)
	client.packets.length = 0
	for (let left = ms; left > 0; left -= 500) {
		vi.advanceTimersByTime(Math.min(500, left))
		await settle(client)
	}
	return client.packets.length
}

describe('meter stream', () => {
	test('sends the report id and the levels set for each channel to the declared UDP port', async () => {
		emulator.setMeter('ch', 1, -10)
		emulator.setMeter('ch', 3, { outputLeft: -6, gateLed: 1 })
		const client = await subscribe(0x57494e47, [1, 3])

		vi.advanceTimersByTime(20)
		await client.received(1)

		const packet = client.packets[0]
		expect(packet.readUInt32BE(0)).toBe(0x57494e47)
		expect(packet.length).toBe(4 + 2 * 22)
		expect(levels(packet).slice(0, 4)).toEqual([-10, -10, -10, -10])
		expect(levels(packet).slice(11, 15)).toEqual([-128, -128, -6, -128])
		expect(packet.readInt16BE(4 + (11 + 6) * 2)).toBe(1)
	})

	test('sends 50 packets a second, with level changes in the next one', async () => {
		const client = await subscribe(1, [1])

		expect(await packetsIn(client, 1000)).toBe(50)
		emulator.setMeter('ch', 1, -20)
		await packetsIn(client, 20)
		expect(levels(client.packets[0])[0]).toBe(-20)
	})

	test('reset returns the meters to silence and turns noise off', async () => {
		emulator.setMeter('ch', 1, -10)
		emulator.meterNoise(true)
		emulator.reset()
		const client = await subscribe(1, [1])

		await packetsIn(client, 100)
		for (const packet of client.packets) expect(levels(packet).slice(0, 4)).toEqual([-128, -128, -128, -128])
	})

	test('reset stops the noise on meters set afterwards', async () => {
		emulator.meterNoise(true)
		emulator.reset()
		emulator.setMeter('ch', 1, -10)
		const client = await subscribe(1, [1])

		await packetsIn(client, 200)
		expect(client.packets.length).toBeGreaterThan(0)
		for (const packet of client.packets) expect(levels(packet)[0]).toBe(-10)
	})

	test('stops 5 s after the last renewal', async () => {
		const client = await subscribe(1, [1])
		vi.advanceTimersByTime(4_000)
		await renew(client, 1)

		expect(await packetsIn(client, 4_900)).toBe(245)
		const expired = emulator.waitFor({ address: 'meters:expire' }, { newOnly: true })
		expect(await packetsIn(client, 200)).toBeLessThan(10)
		await expired
		expect(await packetsIn(client, 1_000)).toBe(0)
		expect(emulator.status().meters).toEqual([])
	})

	test('a renewal after expiry does not bring the report back; a new request does', async () => {
		const client = await subscribe(1, [1])
		vi.advanceTimersByTime(5_000)
		await sendLogged(client, meterBytes(0xd4, ...idBytes(1)), 'meters:id')

		expect(await packetsIn(client, 100)).toBe(0)
		await sendLogged(client, meterBytes(0xd4, ...idBytes(1), 0xdc, 0xab, 0x00, 0xde), 'meters:request')
		expect(await packetsIn(client, 100)).toBe(5)
	})

	test('parses a request written one byte at a time', async () => {
		const client = await connectMeterClient(emulator.nativePort)
		clients.push(client)
		const request = Buffer.concat([
			meterBytes(0xd3, client.udpPort >> 8, client.udpPort & 0xff),
			meterBytes(0xd4, 0xdf, 0, 0, 0xdf, 0xdc, 0xab, 0x04, 0xde),
		])
		const requested = emulator.waitFor({ address: 'meters:request' })
		for (const byte of request) {
			client.write(Uint8Array.of(byte))
			await new Promise((resolve) => setImmediate(resolve))
		}
		await requested

		await packetsIn(client, 20)
		expect(client.packets[0].readUInt32BE(0)).toBe(0xdf0000df)
		expect(emulator.log.at(-1)?.args).toEqual([
			{ type: 'i', value: 0xdf0000df },
			{ type: 's', value: 'chV2 5' },
		])
	})

	test('serves several clients and stops only the one that disconnects', async () => {
		const first = await subscribe(1, [1])
		const second = await subscribe(2, [2, 3])

		await packetsIn(first, 20)
		await second.received(1)
		expect(second.packets[0].length).toBe(4 + 2 * 22)
		expect(emulator.status().meters.map(({ id, meters }) => [id, meters])).toEqual([
			[1, 1],
			[2, 2],
		])

		const closed = emulator.waitFor({ address: 'meters:close' })
		await first.close()
		clients.splice(clients.indexOf(first), 1)
		await closed
		expect(await packetsIn(second, 100)).toBe(5)
		expect(emulator.status().meters).toHaveLength(1)
	})

	test('closes a connection that sends nothing for 10 s', async () => {
		const client = await subscribe(1, [1])
		vi.advanceTimersByTime(3_000)
		await renew(client, 1)
		vi.advanceTimersByTime(9_999)
		await new Promise((resolve) => setImmediate(resolve))
		expect(emulator.log.some((entry) => entry.address === 'meters:close')).toBe(false)

		vi.advanceTimersByTime(1)
		await client.closed
	})
})

describe('faults', () => {
	test('silence stops meter packets as well', async () => {
		const client = await subscribe(1, [1])
		emulator.silence(true)

		expect(await packetsIn(client, 100)).toBe(0)
		emulator.silence(false)
		expect(await packetsIn(client, 100)).toBe(5)
	})

	test('mute keeps the connection and stops the packets', async () => {
		const client = await subscribe(1, [1])
		await emulator.meterFault('mute')

		expect(await packetsIn(client, 100)).toBe(0)
		await renew(client, 1)
		await emulator.meterFault('none')
		expect(await packetsIn(client, 100)).toBe(5)
	})

	test('refuse closes connections and refuses new ones until lifted', async () => {
		const client = await subscribe(1, [1])
		await emulator.meterFault('refuse')
		await client.closed

		await expect(connectMeterClient(emulator.nativePort)).rejects.toThrow(/ECONNREFUSED/)
		await emulator.meterFault('none')
		const again = await subscribe(2, [1])
		expect(await packetsIn(again, 100)).toBe(5)
	})

	test('a restart closes connections and drops new ones until it ends', async () => {
		const client = await subscribe(1, [1])
		emulator.restart(1_000)
		await client.closed

		const during = net.createConnection({ host: '127.0.0.1', port: emulator.nativePort })
		during.on('error', () => undefined)
		await new Promise((resolve) => during.once('close', resolve))

		vi.advanceTimersByTime(1_000)
		const after = await subscribe(2, [1])
		expect(await packetsIn(after, 100)).toBe(5)
	})
})
