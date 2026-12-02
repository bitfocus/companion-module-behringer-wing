import { afterEach, describe, expect, test, vi } from 'vitest'
import { startEmulator, type Emulator } from '../index.ts'
import { connectClient } from './client.ts'

let emulator: Emulator | undefined

afterEach(async () => {
	await emulator?.stop()
	emulator = undefined
	vi.useRealTimers()
})

describe('edit outcome', () => {
	test('reports the stored value of an accepted edit', async () => {
		emulator = await startEmulator()

		expect(emulator.edit('/ch/1/fdr', '-6')).toEqual({ ascii: '-6.0' })
	})

	test('marks an edit that was clamped into range', async () => {
		emulator = await startEmulator()

		expect(emulator.edit('/ch/1/fdr', '20')).toEqual({ ascii: '10.0', problem: 'clamped' })
	})

	test('throws with the reason when the value is rejected', async () => {
		emulator = await startEmulator()

		expect(() => emulator?.edit('/ch/1/eq/mdl', 'NOPE')).toThrow('/ch/1/eq/mdl does not accept "NOPE"')
	})
})

describe('children', () => {
	test('lists the names under a node in tree order', async () => {
		emulator = await startEmulator()

		expect(emulator.children('/ch/1')?.slice(0, 3)).toEqual(['in', 'flt', 'clink'])
	})

	test('lists the top-level names at the root', async () => {
		emulator = await startEmulator()

		expect(emulator.children('/')).toEqual(expect.arrayContaining(['ch', 'bus', '$ctl']))
	})

	test('is undefined for a leaf or an unknown path', async () => {
		emulator = await startEmulator()

		expect(emulator.children('/ch/1/fdr')).toBeUndefined()
		expect(emulator.children('/nope')).toBeUndefined()
	})
})

describe('status', () => {
	test('shows the model and bind address with no holder before any /*S', async () => {
		emulator = await startEmulator({ model: 'rack' })

		expect(emulator.status()).toEqual({
			model: 'rack',
			host: '127.0.0.1',
			port: emulator.port,
			nativePort: emulator.nativePort,
			meters: [],
		})
	})

	test('shows the holder and when it last renewed', async () => {
		vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'], now: 1_000_000 })
		emulator = await startEmulator()
		const client = await connectClient(emulator.port)
		const subscribed = emulator.waitFor({ address: '/*S' })
		client.send('/*S')
		await subscribed
		await client.close()

		expect(emulator.status().holder).toEqual({ peer: `127.0.0.1:${client.port}`, renewedAt: 1_000_000 })
	})
})

describe('log access', () => {
	test('hands each new entry to a listener until it unsubscribes', async () => {
		emulator = await startEmulator()
		const client = await connectClient(emulator.port)
		const seen: string[] = []
		const unsubscribe = emulator.onLog((entry) => seen.push(`${entry.direction} ${entry.address}`))

		client.send('/ch/1/mute')
		await client.next()
		unsubscribe()
		client.send('/ch/1/fdr')
		await client.next()
		await client.close()

		expect(seen).toEqual(['in /ch/1/mute', 'out /ch/1/mute'])
	})

	test('clearLog empties the log', async () => {
		emulator = await startEmulator()
		const client = await connectClient(emulator.port)
		client.send('/ch/1/mute')
		await client.next()
		await client.close()

		emulator.clearLog()

		expect(emulator.log).toEqual([])
	})
})

describe('state', () => {
	test('holds the values that differ from the baseline, in state-file terms', async () => {
		emulator = await startEmulator({ state: { '/ch/2/fdr': -12.5 } })
		emulator.edit('/ch/1/fdr', '-oo')
		emulator.edit('/ch/1/name', 'Vox')
		emulator.edit('/ch/1/eq/mdl', 'soul')
		emulator.edit('/ch/1/mute', '1')
		emulator.edit('/ch/1/pan', '0')

		expect(emulator.state()).toEqual({
			'/ch/2/fdr': -12.5,
			'/ch/1/fdr': -144,
			'/ch/1/name': 'Vox',
			'/ch/1/eq/mdl': 'SOUL',
			'/ch/1/mute': 1,
		})
	})

	test('loads back as the same startup state', async () => {
		const first = await startEmulator()
		first.edit('/ch/1/fdr', '-6')
		first.edit('/$ctl/$stat/selidx', '5')
		const saved = first.state()
		await first.stop()

		emulator = await startEmulator({ state: saved })

		expect(emulator.get('/ch/1/fdr').ascii).toBe('-6.0')
		expect(emulator.get('/$ctl/$stat/selidx').ascii).toBe('5')
	})
})
