import { describe, expect, test, vi } from 'vitest'
import type { NativeClient } from '../console/native-client.ts'
import type { OscArg, WingClient } from '../console/wing-client.ts'
import { guardRunner } from './guard.ts'
import { covers, type Snapshot } from './snapshot.ts'

function clients(): { client: WingClient; native: NativeClient; osc: string[]; nat: string[]; closed: () => boolean } {
	const osc: string[] = []
	const nat: string[] = []
	let closed = false
	const client = {
		sendRaw: (address: string) => void osc.push(address),
		set: () => {
			throw new Error('the guard must not call the Sandbox set of test/console')
		},
	} as unknown as WingClient
	const native = {
		set: async (path: string) => {
			nat.push(path)
			if (path === '/ch/40/led') await new Promise(() => {})
		},
		close: () => (closed = true),
	} as unknown as NativeClient
	return { client, native, osc, nat, closed: () => closed }
}

const arg = (value: number): OscArg => ({ type: 'f', value })

const snapshot: Snapshot = {
	kind: 'generic',
	host: '',
	identity: { raw: '', model: '', name: '', firmware: '' },
	takenAt: '',
	dumps: { '/ch/40': 'fdr=0,', '/dca/16': 'fdr=0,' },
	leaves: [
		{ path: '/ch/40/$solo', args: [] },
		{ path: '/cfg/talk/A/$on', args: [] },
		{ path: '/$ctl/lib/$action', args: [] },
	],
}
const covered = (path: string): boolean => covers(snapshot, path)

describe('runner guard', () => {
	test('sets anything the snapshot covers, DCA 16 and other strips included', async () => {
		const { client, native, osc, nat } = clients()
		const guard = guardRunner(client, native, covered)
		client.set('/dca/16/mute', arg(1))
		client.set('/ch/40/send/1/lvl', arg(0))
		client.set('/cfg/talk/A/$on', arg(1))
		await native.set('/dca/16/fdr', -10)
		expect(osc).toEqual(['/dca/16/mute', '/ch/40/send/1/lvl', '/cfg/talk/A/$on'])
		expect(nat).toEqual(['/dca/16/fdr'])
		expect(guard.refused).toEqual([])
	})

	test('drops a set the snapshot does not cover, so the restore never misses a leaf', async () => {
		const { client, native, osc, nat } = clients()
		const guard = guardRunner(client, native, covered)
		client.set('/ch/1/fdr', arg(0))
		client.set('/ch/40/$mute', arg(1))
		await expect(native.set('/bus/1/fdr', -10)).rejects.toThrow(/Refused/)
		expect(osc).toEqual([])
		expect(nat).toEqual([])
		expect(guard.refused).toEqual(['/ch/1/fdr', '/ch/40/$mute', '/bus/1/fdr'])
	})

	test('never saves, deletes or recalls, even on a covered path', async () => {
		const { client, native, osc } = clients()
		const guard = guardRunner(client, native, () => true)
		client.set('/$ctl/lib/$action', { type: 's', value: 'GO' })
		client.set('/$ctl/cfg/$savenow', arg(1))
		await expect(native.set('/cards/wlive/1/$ctl/formatsdcard', 1)).rejects.toThrow(/Refused/)
		expect(osc).toEqual([])
		expect(guard.refused).toEqual(['/$ctl/lib/$action', '/$ctl/cfg/$savenow', '/cards/wlive/1/$ctl/formatsdcard'])
	})

	test('a native set without an answer throws and closes the client, so the set never goes out late', async () => {
		vi.useFakeTimers()
		try {
			const { client, native, nat, closed } = clients()
			guardRunner(client, native, covered)
			const set = native.set('/ch/40/led', 1)
			const caught = expect(set).rejects.toThrow(/No answer/)
			await vi.advanceTimersByTimeAsync(3000)
			await caught
			expect(closed()).toBe(true)
			await expect(native.set('/ch/40/mute', 1)).rejects.toThrow(/closed/)
			expect(nat).toEqual(['/ch/40/led'])
		} finally {
			vi.useRealTimers()
		}
	})
})
