import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { startEmulator, type Emulator } from '../index.ts'
import { connectClient, sendApplied, type TestClient } from './client.ts'

let emulator: Emulator
let client: TestClient

beforeEach(async () => {
	emulator = await startEmulator()
	client = await connectClient(emulator.port)
})

afterEach(async () => {
	await client.close()
	await emulator.stop()
})

const STRIPS = [
	['/ch/1/in/set/dly', '/ch/1/in/set/dlymode'],
	['/aux/8/in/set/dly', '/aux/8/in/set/dlymode'],
	['/bus/16/dly/dly', '/bus/16/dly/mode'],
	['/mtx/1/dly/dly', '/mtx/1/dly/mode'],
	['/main/4/dly/dly', '/main/4/dly/mode'],
] as const

// From WRP V3.1.3-a; meters from the definitions, which put the top at 150.00002.
const MODES = [
	['M', 150.00002, '150', 0.1],
	['FT', 500, '500', 0.5],
	['MS', 500, '500', 0.5],
	['SMP', 500, '500', 16],
] as const

async function setDelay(path: string, value: number): Promise<void> {
	await sendApplied(emulator, client, path, { type: 'f', value })
}

describe.each(STRIPS)('%s', (amount, mode) => {
	test.each(MODES)('in %s mode a Set at the top is kept', async (name, max, ascii) => {
		emulator.edit(mode, name)
		await setDelay(amount, max)

		expect(emulator.get(amount).ascii).toBe(ascii)
		expect(emulator.log.at(-1)).not.toHaveProperty('problem')
	})

	test.each(MODES)('in %s mode a Set above the top is clamped to it', async (name, _max, ascii) => {
		emulator.edit(mode, name)
		await setDelay(amount, 1000)

		expect(emulator.get(amount).ascii).toBe(ascii)
		expect(emulator.log.at(-1)).toMatchObject({ problem: 'clamped' })
	})

	test.each(MODES)('in %s mode a Set below the bottom is clamped to it', async (name, _max, _ascii, min) => {
		emulator.edit(mode, name)
		await setDelay(amount, 0)

		expect(emulator.get(amount).value).toBe(min)
	})
})

describe('steps', () => {
	test.each([
		['FT', 185.4, '185.5'],
		['MS', 12.34, '12.3'],
		['SMP', 99.6, '100'],
	] as const)('in %s mode %d snaps to %s', async (name, value, ascii) => {
		emulator.edit('/ch/1/in/set/dlymode', name)
		await setDelay('/ch/1/in/set/dly', value)

		expect(emulator.get('/ch/1/in/set/dly').ascii).toBe(ascii)
	})
})

// Unverified on a console: whether a mode change converts, clamps or resets the stored delay. The Emulator clamps.
describe('mode change', () => {
	test('a Set of the mode clamps the stored delay to the new range', async () => {
		emulator.edit('/bus/1/dly/mode', 'FT')
		emulator.edit('/bus/1/dly/dly', '400')
		await sendApplied(emulator, client, '/bus/1/dly/mode', { type: 's', value: 'M' })

		expect(emulator.get('/bus/1/dly/dly').ascii).toBe('150')
	})

	test('a mode change at the console raises the stored delay to the new bottom', () => {
		emulator.edit('/ch/1/in/set/dly', '10')
		emulator.edit('/ch/1/in/set/dlymode', 'SMP')

		expect(emulator.get('/ch/1/in/set/dly').ascii).toBe('16')
	})

	test('a delay inside the new range is kept', () => {
		emulator.edit('/ch/1/in/set/dlymode', 'MS')
		emulator.edit('/ch/1/in/set/dly', '20')
		emulator.edit('/ch/1/in/set/dlymode', 'FT')

		expect(emulator.get('/ch/1/in/set/dly').ascii).toBe('20')
	})

	test('the holder hears the clamped delay', async () => {
		emulator.edit('/ch/1/in/set/dlymode', 'MS')
		emulator.edit('/ch/1/in/set/dly', '300')
		client.send('/*S')
		await client.quiet()
		await sendApplied(emulator, client, '/ch/1/in/set/dlymode', { type: 's', value: 'M' })

		const events = await client.quiet()
		expect(events).toContainEqual({ address: '/ch/1/in/set/dly', args: [{ type: 'f', value: 150 }] })
	})

	test('the startup state takes the delay in the mode it sets', async () => {
		const restored = await startEmulator({ state: { '/ch/1/in/set/dly': 400, '/ch/1/in/set/dlymode': 'FT' } })
		try {
			expect(restored.get('/ch/1/in/set/dly').ascii).toBe('400')
		} finally {
			await restored.stop()
		}
	})

	test('a startup mode alone brings the delay into its range', async () => {
		const restored = await startEmulator({ state: { '/mtx/2/dly/mode': 'SMP' } })
		try {
			expect(restored.get('/mtx/2/dly/dly').ascii).toBe('16')
		} finally {
			await restored.stop()
		}
	})
})
