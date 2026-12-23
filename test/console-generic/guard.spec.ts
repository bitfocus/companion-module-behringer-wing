import { describe, expect, test, vi } from 'vitest'
import type { NativeClient } from '../console/native-client.ts'
import type { WingClient } from '../console/wing-client.ts'
import { guardRunner } from './guard.ts'

function clients(): { client: WingClient; native: NativeClient; osc: string[]; nat: string[] } {
	const osc: string[] = []
	const nat: string[] = []
	const client = { set: (address: string) => void osc.push(address) } as unknown as WingClient
	const native = {
		set: async (path: string) => {
			nat.push(path)
			if (path === '/ch/40/led') await new Promise(() => {})
		},
	} as unknown as NativeClient
	return { client, native, osc, nat }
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

	test('a native set without an answer throws', async () => {
		vi.useFakeTimers()
		try {
			const { client, native } = clients()
			guardRunner(client, native)
			const set = native.set('/ch/40/led', 1)
			const caught = expect(set).rejects.toThrow(/No answer/)
			await vi.advanceTimersByTimeAsync(3000)
			await caught
		} finally {
			vi.useRealTimers()
		}
	})
})
