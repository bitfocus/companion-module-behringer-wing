import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { startEmulator, type Emulator } from '../../emulator/src/index.ts'
import { openOscClient, type OscClient } from '../src/osc-client.ts'

describe('the Live Run OSC client', () => {
	let emulator: Emulator
	let client: OscClient

	beforeEach(async () => {
		emulator = await startEmulator({ model: 'compact' })
		client = await openOscClient({ host: '127.0.0.1', port: emulator.port, timeoutMs: 100, retries: 1 })
	})
	afterEach(async () => {
		await client.close()
		await emulator.stop()
	})

	it('reads the console identity', async () => {
		expect(await client.identity()).toMatch(/^WING,.*,wing-compact,/)
	})

	it('reads a value back with its ascii text', async () => {
		emulator.edit('/ch/40/fdr', '-12.0')
		expect((await client.get('/ch/40/fdr')).ascii).toBe('-12.0')
	})

	it('restores a reading exactly as it was read', async () => {
		const names = await client.get('/ch/40/name')
		const fader = await client.get('/ch/40/fdr')
		const colour = await client.get('/ch/40/col')
		emulator.edit('/ch/40/name', 'Other')
		emulator.edit('/ch/40/fdr', '+5.0')
		emulator.edit('/ch/40/col', '7')
		for (const reading of [names, fader, colour]) await client.restore(reading)
		expect(emulator.get('/ch/40/name').ascii).toBe(names.ascii)
		expect(emulator.get('/ch/40/fdr').ascii).toBe(fader.ascii)
		expect(emulator.get('/ch/40/col').ascii).toBe(colour.ascii)
	})

	it('gives up on a path the console does not answer', async () => {
		await expect(client.get('/ch/40/nothing')).rejects.toThrow(/no reply/i)
	})

	it('never takes the Subscription', async () => {
		await client.get('/ch/40/fdr')
		await client.identity()
		expect(emulator.log.some((e) => e.direction === 'in' && e.address.startsWith('/*'))).toBe(false)
	})
})
