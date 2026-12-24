import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import { startEmulator, type Emulator } from '../../emulator/src/index.ts'
import { readIdentity } from '../console/snapshot.ts'
import { text, WingClient } from '../console/wing-client.ts'
import type { AutoCtx } from './checks.ts'
import { guardRunner } from './guard.ts'
import { pickNumbers } from './plan.ts'
import { PREAMP_GROUP, PREAMP_INPUT, preampLeaf } from './preamp.ts'
import { absentInState, afterSent, noPreamp, reachable } from './proofs.ts'
import { shows } from './readback.ts'
import { restoreLocal } from './restore.ts'
import { covers, takeSnapshot, type Snapshot } from './snapshot.ts'

let emulator: Emulator
let client: WingClient
let snapshot: Snapshot

const GAIN = '/ch/1/in/set/$g'

beforeAll(async () => {
	emulator = await startEmulator({
		model: 'compact',
		port: 0,
		nativePort: 0,
		state: {
			'/ch/1/in/conn/grp': 'USB',
			'/ch/1/in/conn/in': 3,
			'/ch/2/in/conn/grp': 'OFF',
			'/ch/3/in/conn/grp': 'LCL',
			'/ch/3/in/conn/in': 3,
		},
	})
	client = await WingClient.open('127.0.0.1', emulator.port)
	snapshot = await takeSnapshot(client, '127.0.0.1', await readIdentity(client), [
		GAIN,
		'/ch/40/in/set/$g',
		'/ch/1/fdr',
		'/ch/40/fdr',
	])
	guardRunner(client, undefined, (path) => covers(snapshot, path))
}, 30_000)

afterAll(async () => {
	await client.close()
	await emulator.stop()
})

function ctxOf(sent: AutoCtx['module']['sent'] = []): AutoCtx {
	return {
		protocol: 'osc',
		emulator: true,
		client,
		quarantined: new Set<string>(),
		refuses: (path: string) => !covers(snapshot, path),
		module: { sent, host: { instance: { session: undefined } } },
	} as unknown as AutoCtx
}

describe('the gain twin of an input strip', () => {
	test('the snapshot holds the headamp of the local preamp and so covers the `$g` of each strip a check sets', () => {
		const head = `/io/in/${PREAMP_GROUP}/${PREAMP_INPUT}/g`
		expect(PREAMP_INPUT).toBe(24)
		expect(preampLeaf(GAIN)).toBe(head)
		expect(snapshot.twins).toMatchObject({ [GAIN]: head, '/ch/40/in/set/$g': head })
		expect(covers(snapshot, head)).toBe(true)
		expect(covers(snapshot, '/ch/40/in/set/$g')).toBe(true)
		expect(covers(snapshot, '/ch/5/in/set/$g')).toBe(false)
	})

	test('a gain pick lands on the 2.5 dB steps of the local headamp, and one step reads as shown', () => {
		expect(pickNumbers('linear', '/ch/40/in/set/$g')).toEqual([10, 32.5])
		const reply = (value: number) => ({
			address: '/ch/40/in/set/$g',
			args: [
				{ type: 's' as const, value: value.toFixed(1) },
				{ type: 'f' as const, value: 0 },
				{ type: 'f' as const, value },
			],
		})
		expect(shows('/ch/40/in/set/$g', 9.1, reply(10))).toBe(true)
		expect(shows('/ch/40/in/set/$g', 9.1, reply(12.5))).toBe(false)
	})

	test('a check on `$g` first puts its strip on the local preamp, and the restore puts the source back', async () => {
		const ctx = ctxOf()
		expect(await reachable(ctx, GAIN)).toBe(true)
		expect(text(await client.get('/ch/1/in/conn/grp'))).toBe(PREAMP_GROUP)
		expect(text(await client.get('/ch/1/in/conn/in'))).toBe(String(PREAMP_INPUT))
		const outcome = await restoreLocal(client, snapshot)
		expect(outcome.quarantined).toEqual([])
		expect(text(await client.get('/ch/1/in/conn/grp'))).toBe('USB')
		expect(text(await client.get('/ch/1/in/conn/in'))).toBe('3')
	})

	test('a strip with no `$g` even on the local preamp is skipped with the reason', async () => {
		const ctx = ctxOf()
		expect(await reachable(ctx, '/ch/40/in/set/$g')).toBe(false)
		expect(noPreamp(ctx, '/ch/40/in/set/$g')).toMatch(
			/^no preamp: no answer on \/ch\/40\/in\/set\/\$g with its input on LCL 24/,
		)
		await restoreLocal(client, snapshot)
	})

	test('the sweep excuses a `$g` whose input has no preamp and a save command, not a path the module reads', async () => {
		const absent = await absentInState(ctxOf(), [
			'/ch/2/in/set/$g',
			'/ch/3/in/set/$g',
			'/$ctl/cfg/$savenow',
			'/cfg/mon/1/lvl',
		])
		expect(absent.get('/ch/2/in/set/$g')).toBe('their input has no preamp')
		expect(absent.has('/ch/3/in/set/$g')).toBe(false)
		expect(absent.get('/$ctl/cfg/$savenow')).toMatch(/^a save command/)
		expect(absent.has('/cfg/mon/1/lvl')).toBe(false)
	})
})

test('a failure names the last set the module sent on the path', () => {
	const ctx = ctxOf([
		{ address: '/ch/40/eq/lf', args: [{ type: 's', value: '*' }], blocked: false },
		{ address: '/ch/40/eq/lf', args: [{ type: 'i', value: 5015 }], blocked: false },
		{ address: '/ch/40/fdr', args: [{ type: 'f', value: 0 }], blocked: false },
	])
	expect(afterSent('80.2 (80.196)', ctx, '/ch/40/eq/lf', 0)).toBe('80.2 (80.196) after the module sent i 5015')
	expect(afterSent(undefined, ctx, '/ch/40/eq/lg', 0)).toBe('(no answer) after the module sent nothing')
})
