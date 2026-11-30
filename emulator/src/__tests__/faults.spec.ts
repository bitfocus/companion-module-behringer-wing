import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { startEmulator, type Emulator } from '../index.ts'
import { connectClient, type TestClient } from './client.ts'

let emulator: Emulator
let module: TestClient

beforeEach(async () => {
	vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
	emulator = await startEmulator()
	module = await connectClient(emulator.port)
})

afterEach(async () => {
	await module.close()
	await emulator.stop()
	vi.useRealTimers()
})

/** Lets socket traffic through until the Emulator has logged `count` inbound messages to `address`. */
async function arrived(address: string, count = 1): Promise<void> {
	for (let turn = 0; turn < 1000; turn++) {
		if (emulator.log.filter((entry) => entry.direction === 'in' && entry.address === address).length >= count) return
		await new Promise((resolve) => setImmediate(resolve))
	}
	throw new Error(`${address} never arrived`)
}

const outgoing = (): string[] =>
	emulator.log.filter((entry) => entry.direction === 'out').map((entry) => `${entry.peer} ${entry.address}`)

test('while silenced, incoming messages are logged and nothing goes out', async () => {
	module.send('/*S')
	await arrived('/*S')
	emulator.silence(true)

	module.send('/ch/1/mute')
	await arrived('/ch/1/mute')
	emulator.edit('/ch/1/mute', '1')

	expect(outgoing()).toEqual([])
})

test('lifting the silence lets replies out again', async () => {
	emulator.silence(true)
	emulator.silence(false)

	module.send('/ch/1/mute')

	expect((await module.next()).address).toBe('/ch/1/mute')
})

test('a restart forgets the holder, also when it renews during the restart', async () => {
	module.send('/*S')
	await arrived('/*S')

	emulator.restart(1_000)
	module.send('/*S')
	await arrived('/*S', 2)
	vi.advanceTimersByTime(1_000)
	emulator.edit('/ch/1/mute', '1')

	expect(outgoing()).toEqual([])
})

test('after a restart the Emulator answers again with its values kept', async () => {
	emulator.edit('/ch/1/name', 'Vox')
	emulator.restart(1_000)
	module.send('/ch/1/name')
	await arrived('/ch/1/name')

	vi.advanceTimersByTime(1_000)
	module.send('/ch/1/name')

	expect(await module.next()).toEqual({ address: '/ch/1/name', args: [{ type: 's', value: 'Vox' }] })
	expect(outgoing()).toEqual([`127.0.0.1:${module.port} /ch/1/name`])
})

test('a stolen Subscription sends events to the Rival until the holder renews', async () => {
	module.send('/*S')
	await arrived('/*S')

	emulator.stealSubscription()
	emulator.edit('/ch/1/mute', '1')
	module.send('/*S')
	await arrived('/*S', 2)
	emulator.edit('/ch/1/mute', '0')

	expect(outgoing()).toEqual([
		'127.0.0.1:9 /ch/1/mute',
		'127.0.0.1:9 /ch/1/$mute',
		'module /ch/1/mute',
		'module /ch/1/$mute',
	])
})
