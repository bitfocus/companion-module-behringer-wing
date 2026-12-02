import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { startEmulator, type Emulator } from '../index.ts'
import { connectClient, type TestClient } from './client.ts'

let emulator: Emulator
let module: TestClient
let other: TestClient

beforeEach(async () => {
	emulator = await startEmulator()
	module = await connectClient(emulator.port)
	other = await connectClient(emulator.port)
})

afterEach(async () => {
	await module.close()
	await other.close()
	await emulator.stop()
	vi.useRealTimers()
})

/** Lets socket traffic through until the Emulator has logged `count` inbound `/*S`. */
async function subscribed(count = 1): Promise<void> {
	for (let turn = 0; turn < 1000; turn++) {
		if (emulator.log.filter((entry) => entry.direction === 'in' && entry.address === '/*S').length >= count) return
		await new Promise((resolve) => setImmediate(resolve))
	}
	throw new Error('/*S never arrived')
}

describe('change events', () => {
	test('an edit reaches the holder in the native type', async () => {
		module.send('/*S')
		await subscribed()

		emulator.edit('/ch/1/mute', '1')

		expect(await module.next()).toEqual({ address: '/ch/1/mute', args: [{ type: 'i', value: 1 }] })
	})

	test('floats go out as ,f and enums and strings as ,s', async () => {
		module.send('/*S')
		await subscribed()

		emulator.edit('/ch/1/eq/mdl', 'soul')
		emulator.edit('/ch/1/name', 'Vox')
		emulator.edit('/ch/1/pan', '-20')

		expect(await module.quiet()).toEqual([
			{ address: '/ch/1/eq/mdl', args: [{ type: 's', value: 'SOUL' }] },
			{ address: '/ch/1/name', args: [{ type: 's', value: 'Vox' }] },
			{ address: '/ch/1/$name', args: [{ type: 's', value: 'Vox' }] },
			{ address: '/ch/1/pan', args: [{ type: 'f', value: -20 }] },
		])
	})

	test('a $-twin follows the event where the definitions list one', async () => {
		module.send('/*S')
		await subscribed()

		emulator.edit('/ch/1/fdr', '-6')

		expect(await module.quiet()).toEqual([
			{ address: '/ch/1/fdr', args: [{ type: 'f', value: -6 }] },
			{ address: '/ch/1/$fdr', args: [{ type: 'f', value: -6 }] },
		])
	})

	test("another client's Set reaches the holder only as the $-twin", async () => {
		module.send('/*S')
		await subscribed()

		other.send('/ch/1/mute', { type: 'i', value: 1 })

		expect(await module.quiet()).toEqual([{ address: '/ch/1/$mute', args: [{ type: 'i', value: 1 }] }])
		expect(await other.quiet()).toEqual([])
	})

	test("the holder's own Set comes back as the $-twin", async () => {
		module.send('/*S')
		await subscribed()

		module.send('/ch/1/mute', { type: 'i', value: 1 })

		expect(await module.quiet()).toEqual([{ address: '/ch/1/$mute', args: [{ type: 'i', value: 1 }] }])
		expect(emulator.get('/ch/1/mute').value).toBe(1)
	})

	test('a Set on a parameter without a $-twin sends no event', async () => {
		module.send('/*S')
		await subscribed()

		other.send('/ch/1/pan', { type: 'f', value: -20 })

		expect(await module.quiet()).toEqual([])
	})

	test('an ignored Set sends no event', async () => {
		module.send('/*S')
		await subscribed()

		other.send('/ch/1/eq/mdl', { type: 's', value: 'NOPE' })

		expect(await module.quiet()).toEqual([])
	})

	test('without a holder an edit goes nowhere, and Get and Set still work', async () => {
		emulator.edit('/ch/1/mute', '1')
		other.send('/ch/1/fdr', { type: 'i', value: -10 })
		other.send('/ch/1/fdr')

		expect((await other.next()).args[0]).toEqual({ type: 's', value: '-10.0' })
		expect(await module.quiet()).toEqual([])
	})

	test('/*S gets no reply', async () => {
		module.send('/*S')

		expect(await module.quiet()).toEqual([])
	})
})

describe('holder', () => {
	test('the last client to ask wins', async () => {
		module.send('/*S')
		await subscribed(1)
		other.send('/*S')
		await subscribed(2)

		emulator.edit('/ch/1/mute', '1')

		expect(await other.next()).toEqual({ address: '/ch/1/mute', args: [{ type: 'i', value: 1 }] })
		expect(await module.quiet()).toEqual([])
	})

	test.each(['/*s', '/*b'])('%s takes the same slot', async (address) => {
		module.send('/*S')
		await subscribed()
		other.send(address)
		await vi.waitUntil(() => emulator.log.some((entry) => entry.address === address))

		emulator.edit('/ch/1/mute', '1')

		expect((await other.next()).address).toBe('/ch/1/mute')
		expect(await module.quiet()).toEqual([])
	})

	test('the log labels the holder module and other clients by ip:port', async () => {
		module.send('/*S')
		await subscribed()
		other.send('/?')
		await other.next()

		emulator.edit('/ch/1/mute', '1')
		await module.next()

		const peers = emulator.log.map((entry) => `${entry.direction} ${entry.peer} ${entry.address}`)
		expect(peers).toEqual([
			'in module /*S',
			`in 127.0.0.1:${other.port} /?`,
			`out 127.0.0.1:${other.port} /*`,
			'out module /ch/1/mute',
			'out module /ch/1/$mute',
		])
	})
})

describe('expiry', () => {
	beforeEach(() => {
		vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
	})

	const sentToModule = (): string[] =>
		emulator.log.filter((entry) => entry.direction === 'out' && entry.peer === 'module').map((entry) => entry.address)

	test('the holder still gets events just before 10 s', async () => {
		module.send('/*S')
		await subscribed()

		vi.advanceTimersByTime(9_999)
		emulator.edit('/ch/1/mute', '1')

		expect(sentToModule()).toEqual(['/ch/1/mute', '/ch/1/$mute'])
	})

	test('the holder is dropped 10 s after its last /*S', async () => {
		module.send('/*S')
		await subscribed()

		vi.advanceTimersByTime(10_000)
		emulator.edit('/ch/1/mute', '1')

		expect(sentToModule()).toEqual([])
	})

	test('a dropped holder is logged by ip:port again', async () => {
		module.send('/*S')
		await subscribed()
		vi.advanceTimersByTime(10_000)

		module.send('/?')
		await vi.waitFor(() => expect(emulator.log.at(-1)?.direction).toBe('out'), { interval: 0 })

		expect(emulator.log.at(-1)?.peer).toBe(`127.0.0.1:${module.port}`)
	})

	test('a duplicate /*S refreshes the timer', async () => {
		module.send('/*S')
		await subscribed(1)
		vi.advanceTimersByTime(6_000)
		module.send('/*S')
		await subscribed(2)

		vi.advanceTimersByTime(6_000)
		emulator.edit('/ch/1/mute', '1')

		expect(sentToModule()).toEqual(['/ch/1/mute', '/ch/1/$mute'])
	})

	test('stop clears the expiry timer', async () => {
		module.send('/*S')
		await subscribed()

		await emulator.stop()

		expect(vi.getTimerCount()).toBe(0)
	})
})
