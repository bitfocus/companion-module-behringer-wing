import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import { startEmulator, type Emulator } from '../../emulator/src/index.ts'
import { readIdentity } from '../console/snapshot.ts'
import { text, WingClient } from '../console/wing-client.ts'
import { guardRunner } from './guard.ts'
import { restoreLocal } from './restore.ts'
import { covers, extendSnapshot, takeSnapshot, type Snapshot } from './snapshot.ts'

let emulator: Emulator
let client: WingClient
let snapshot: Snapshot

const PATHS = ['/ch/40/fdr', '/ch/40/$solo', '/ch/40/eq/mdl', '/ch/40/send/1/lvl', '/cfg/talk/A/$on', '/dca/16/mute']

beforeAll(async () => {
	emulator = await startEmulator({ model: 'compact', port: 0, nativePort: 0 })
	client = await WingClient.open('127.0.0.1', emulator.port)
	snapshot = await takeSnapshot(client, '127.0.0.1', await readIdentity(client), PATHS)
	guardRunner(client, undefined, (path) => covers(snapshot, path))
}, 30_000)

afterAll(async () => {
	await client.close()
	await emulator.stop()
})

const read = async (path: string): Promise<string | undefined> => text(await client.get(path))

describe('the generic snapshot', () => {
	test('covers the strips of the paths a check sets, and their `$` leaves only when named', () => {
		expect(Object.keys(snapshot.dumps).sort()).toEqual(['/ch/40', '/dca/16'])
		for (const path of [...PATHS, '/ch/40/eq/1g', '/ch/40/send/16/on']) expect(covers(snapshot, path), path).toBe(true)
		for (const path of ['/ch/1/fdr', '/ch/40/$mute', '/cfg/talk/B/$on'])
			expect(covers(snapshot, path), path).toBe(false)
	})

	test('a later remember adds a strip whole', async () => {
		const copy: Snapshot = structuredClone(snapshot)
		await extendSnapshot(client, copy, ['/bus/3/fdr'])
		expect(covers(copy, '/bus/3/mute')).toBe(true)
		expect(copy.leaves.length).toBeGreaterThan(snapshot.leaves.length)
	})

	test('puts back a fader, a `$` twin, a model switch, a send, a config leaf and a DCA', async () => {
		const before = new Map<string, string | undefined>()
		for (const p of PATHS) before.set(p, await read(p))
		client.set('/ch/40/fdr', { type: 'f', value: -3 })
		client.set('/ch/40/$solo', { type: 's', value: before.get('/ch/40/$solo') === '1' ? '0' : '1' })
		client.set('/ch/40/eq/mdl', { type: 's', value: before.get('/ch/40/eq/mdl') === 'SOUL' ? 'E88' : 'SOUL' })
		client.set('/ch/40/send/1/lvl', { type: 'f', value: -7 })
		client.set('/cfg/talk/A/$on', { type: 's', value: before.get('/cfg/talk/A/$on') === '1' ? '0' : '1' })
		client.set('/dca/16/mute', { type: 's', value: before.get('/dca/16/mute') === '1' ? '0' : '1' })
		await new Promise((r) => setTimeout(r, 50))
		const changed = await Promise.all(PATHS.map(async (p) => (await read(p)) !== before.get(p)))
		expect(changed.every(Boolean)).toBe(true)
		const outcome = await restoreLocal(client, snapshot)
		expect(outcome.quarantined).toEqual([])
		for (const p of PATHS) expect(await read(p), p).toBe(before.get(p))
	})
})
