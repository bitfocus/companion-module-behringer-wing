import { describe, expect, test, vi } from 'vitest'
import type { NativeClient } from '../console/native-client.ts'
import type { WingClient } from '../console/wing-client.ts'
import { refuseReadOnly, type Snapshot } from '../console/snapshot.ts'
import { guardRunner, READ_ONLY } from './guard.ts'

function clients(): { client: WingClient; native: NativeClient; osc: string[]; nat: string[]; closed: () => boolean } {
	const osc: string[] = []
	const nat: string[] = []
	let closed = false
	const client = { set: (address: string) => void osc.push(address) } as unknown as WingClient
	const native = {
		set: async (path: string) => {
			nat.push(path)
			if (path === '/ch/40/led') await new Promise(() => {})
		},
		close: () => (closed = true),
	} as unknown as NativeClient
	return { client, native, osc, nat, closed: () => closed }
}

describe('runner guard', () => {
	test('drops every set under DCA 16, even with consent', async () => {
		const { client, native, osc, nat } = clients()
		const guard = guardRunner(client, native)
		guard.consent('/dca/16/mute')
		client.set('/dca/16/mute', { type: 'i', value: 1 })
		await expect(native.set('/dca/16/fdr', -10)).rejects.toThrow(/Refused/)
		expect(osc).toEqual([])
		expect(nat).toEqual([])
		expect(guard.refused).toEqual(['/dca/16/mute', '/dca/16/fdr'])
	})

	test('lets a held-back path through only after consent', async () => {
		const { client, native, osc } = clients()
		const guard = guardRunner(client, native)
		client.set('/ch/40/in/set/$g', { type: 'f', value: 10 })
		expect(osc).toEqual([])
		guard.consent('/ch/40/in/set/$g')
		client.set('/ch/40/in/set/$g', { type: 'f', value: 10 })
		client.set('/ch/40/fdr', { type: 'f', value: 0 })
		expect(osc).toEqual(['/ch/40/in/set/$g', '/ch/40/fdr'])
	})

	test('drops sets outside the Sandbox and on sends to other busses and matrices, over native too', async () => {
		const { client, native, osc, nat } = clients()
		const guard = guardRunner(client, native)
		await expect(native.set('/ch/1/fdr', -10)).rejects.toThrow(/Refused/)
		guard.consent('/ch/40/send/1/lvl')
		client.set('/ch/40/send/1/lvl', { type: 'f', value: 0 })
		client.set('/bus/16/send/MX1/on', { type: 'i', value: 1 })
		client.set('/ch/40/send/16/lvl', { type: 'f', value: 0 })
		await native.set('/ch/40/send/MX8/on', 1)
		expect(osc).toEqual(['/ch/40/send/16/lvl'])
		expect(nat).toEqual(['/ch/40/send/MX8/on'])
		expect(guard.refused).toEqual(['/ch/1/fdr', '/ch/40/send/1/lvl', '/bus/16/send/MX1/on'])
	})

	test('a native set without an answer throws and closes the client, so the set never goes out late', async () => {
		vi.useFakeTimers()
		try {
			const { client, native, nat, closed } = clients()
			guardRunner(client, native)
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

	test('the restore in its own process, after Ctrl-C, leaves DCA 16 alone too', () => {
		const { client, osc } = clients()
		const snapshot = { readOnly: [...READ_ONLY] } as unknown as Snapshot
		const dropped = refuseReadOnly(client, snapshot)
		client.set('/dca/16/fdr', { type: 'f', value: 0 })
		client.set('/dca/160/fdr', { type: 'f', value: 0 })
		client.set('/ch/40/fdr', { type: 'f', value: 0 })
		expect(dropped).toEqual(['/dca/16/fdr'])
		expect(osc).toEqual(['/dca/160/fdr', '/ch/40/fdr'])
	})
})
