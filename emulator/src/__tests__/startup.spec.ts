import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, test } from 'vitest'
import { loadTree } from '../schema-tree.ts'
import { readStateFile } from '../state.ts'
import { startEmulator, type Emulator, type StartOptions } from '../index.ts'
import { connectClient, sendApplied, type TestClient } from './client.ts'

let emulator: Emulator | undefined
let client: TestClient | undefined

afterEach(async () => {
	await client?.close()
	await emulator?.stop()
	client = undefined
	emulator = undefined
})

async function start(options?: StartOptions): Promise<{ emulator: Emulator; client: TestClient }> {
	emulator = await startEmulator(options)
	client = await connectClient(emulator.port)
	return { emulator, client }
}

describe('parameter tree', () => {
	test('answers Get for a path from the definitions', async () => {
		const { client } = await start()
		client.send('/bus/16/send/1/lvl')

		const reply = await client.next()
		expect(reply.address).toBe('/bus/16/send/1/lvl')
		expect(reply.args.map((a) => a.type).join('')).toBe('sff')
	})

	test('serves paths from the overlay', () => {
		const dir = mkdtempSync(join(tmpdir(), 'wing-overlay-'))
		const overlayPath = join(dir, 'overlay.json')
		writeFileSync(
			overlayPath,
			JSON.stringify({ definitions: [{ path: '/cfg/clkrate', type: 'integer', min: 0, max: 1, source: 'test' }] }),
		)

		expect(loadTree({ overlayPath }).lookup('/cfg/clkrate')).toEqual({ type: 'int', min: 0, max: 1 })
	})
})

describe('baseline values', () => {
	test.each([
		['a fader sits at 0 dB', '/ch/1/fdr', { ascii: '0.0', value: 0 }],
		['a range around 0 starts at 0', '/ch/1/pan', { value: 0 }],
		['a range above 0 starts at its minimum', '/ch/1/flt/lcf', { value: 20 }],
		['a range below 0 starts at its maximum', '/io/in/OSC/1/osc/lvl', { ascii: '-6.0', value: -6 }],
		['an int starts at 0', '/ch/1/mute', { ascii: '0', value: 0 }],
		['an enum starts at its first item', '/ch/1/eq/mdl', { ascii: 'STD', value: 'STD' }],
		['a string starts empty', '/ch/1/name', { ascii: '', value: '' }],
	])('%s', async (_name, path, expected) => {
		const { emulator } = await start()

		expect(emulator.get(path)).toMatchObject(expected)
	})

	test('a fader at the bottom reads -oo, a dB range at its minimum does not', async () => {
		const { emulator } = await start()
		emulator.edit('/ch/1/fdr', '-144')
		emulator.edit('/io/in/OSC/1/osc/lvl', '-40')

		expect(emulator.get('/ch/1/fdr').ascii).toBe('-oo')
		expect(emulator.get('/io/in/OSC/1/osc/lvl').ascii).toBe('-40.0')
	})

	test('a fader reports raw on the console fader law', async () => {
		const { emulator } = await start()

		expect(emulator.get('/ch/1/fdr').raw).toBeCloseTo(0.75, 5)
		emulator.edit('/ch/1/fdr', '10')
		expect(emulator.get('/ch/1/fdr').raw).toBe(1)
		emulator.edit('/ch/1/fdr', '-oo')
		expect(emulator.get('/ch/1/fdr').raw).toBe(0)
	})
})

describe('startup state', () => {
	test('a state passed at start overrides the baseline', async () => {
		const { emulator } = await start({
			state: { '/ch/1/fdr': -12.5, '/ch/1/mute': 1, '/ch/1/name': 'Kick', '/ch/1/eq/mdl': 'soul' },
		})

		expect(emulator.get('/ch/1/fdr')).toMatchObject({ ascii: '-12.5', value: -12.5 })
		expect(emulator.get('/ch/1/mute').value).toBe(1)
		expect(emulator.get('/ch/1/name').value).toBe('Kick')
		expect(emulator.get('/ch/1/eq/mdl').value).toBe('SOUL')
	})

	test('a state value may be the console ascii text', async () => {
		const { emulator } = await start({ state: { '/ch/1/fdr': '-oo', '/ch/2/mute': '1' } })

		expect(emulator.get('/ch/1/fdr').value).toBe(-144)
		expect(emulator.get('/ch/2/mute').value).toBe(1)
	})

	test('a state with an unknown path or an unusable value fails the start', async () => {
		await expect(startEmulator({ state: { '/ch/1/nope': 1 } })).rejects.toThrow('/ch/1/nope')
		await expect(startEmulator({ state: { '/ch/1/eq/mdl': 'NOPE' } })).rejects.toThrow('/ch/1/eq/mdl')
	})

	test('reset returns to exactly the startup state', async () => {
		const { emulator, client } = await start({ state: { '/ch/1/fdr': -20 } })
		emulator.edit('/ch/1/fdr', '5')
		emulator.edit('/ch/1/name', 'Vox')
		await sendApplied(emulator, client, '/ch/3/mute', { type: 'i', value: 1 })

		emulator.reset()

		expect(emulator.get('/ch/1/fdr').value).toBe(-20)
		expect(emulator.get('/ch/1/name').value).toBe('')
		expect(emulator.get('/ch/3/mute').value).toBe(0)
	})

	test('a state file is read as JSON path to value', async () => {
		const dir = mkdtempSync(join(tmpdir(), 'wing-state-'))
		const statePath = join(dir, 'state.json')
		writeFileSync(statePath, JSON.stringify({ '/ch/1/fdr': -3 }))

		const { emulator } = await start({ state: readStateFile(statePath) })

		expect(emulator.get('/ch/1/fdr').value).toBe(-3)
	})
})

describe('model', () => {
	test.each([
		['full', 'ngc-full'],
		['rack', 'wing-rack'],
		['compact', 'wing-compact'],
	] as const)('%s answers /? as %s on the same tree', async (model, name) => {
		const { client } = await start({ model })
		client.send('/?')

		expect((await client.next()).args[0].value).toBe(`WING,127.0.0.1,WING-EMU,${name},EMU-0000001,3.0.5`)
		client.send('/ch/1/fdr')
		expect((await client.next()).address).toBe('/ch/1/fdr')
	})
})

describe('startup time', () => {
	test('a fresh Emulator starts fast enough to use one per test', async () => {
		await startEmulator().then(async (warm) => warm.stop())
		// CPU time, not wall time: a full parallel run leaves the worker waiting for a core, which says nothing about the Emulator.
		const began = process.cpuUsage()
		const { emulator } = await start({ state: { '/ch/1/fdr': -10 } })
		const took = process.cpuUsage(began)

		expect(emulator.get('/ch/1/fdr').value).toBe(-10)
		expect((took.user + took.system) / 1000).toBeLessThan(200)
	})
})
