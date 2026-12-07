import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Liveness } from '../liveness.js'

describe('Liveness', () => {
	let probes: number
	let events: string[]
	let liveness: Liveness

	beforeEach(() => {
		vi.useFakeTimers()
		probes = 0
		events = []
		liveness = new Liveness(() => probes++, {
			alive: (recovered) => events.push(recovered ? 'recovered' : 'alive'),
			timeout: () => events.push('timeout'),
		})
		liveness.start()
	})

	afterEach(() => {
		liveness.stop()
		vi.useRealTimers()
	})

	it('probes on start and every 2 seconds', async () => {
		expect(probes).toBe(1)
		await vi.advanceTimersByTimeAsync(1999)
		expect(probes).toBe(1)
		await vi.advanceTimersByTimeAsync(1)
		expect(probes).toBe(2)
		await vi.advanceTimersByTimeAsync(4000)
		expect(probes).toBe(4)
	})

	it('signals a timeout after 5 seconds of silence, once', async () => {
		await vi.advanceTimersByTimeAsync(4999)
		expect(events).toEqual([])
		await vi.advanceTimersByTimeAsync(1)
		expect(events).toEqual(['timeout'])
		await vi.advanceTimersByTimeAsync(20000)
		expect(events).toEqual(['timeout'])
	})

	it('signals alive on the first answer only, and stays alive while answers keep arriving', async () => {
		for (let t = 0; t < 20000; t += 2000) {
			liveness.heard()
			await vi.advanceTimersByTimeAsync(2000)
		}
		expect(events).toEqual(['alive'])
	})

	it('signals one recovery per recovery and one timeout per silence', async () => {
		liveness.heard()
		await vi.advanceTimersByTimeAsync(5000)
		liveness.heard()
		liveness.heard()
		await vi.advanceTimersByTimeAsync(5000)
		liveness.heard()
		expect(events).toEqual(['alive', 'timeout', 'recovered', 'timeout', 'recovered'])
	})

	it('signals alive again on the next answer after forgetting the last one', async () => {
		liveness.heard()
		liveness.forgetAnswer()
		liveness.heard()
		await vi.advanceTimersByTimeAsync(5000)
		liveness.forgetAnswer()
		liveness.heard()
		expect(events).toEqual(['alive', 'alive', 'timeout', 'recovered'])
	})

	it('stops probing and signalling when stopped', async () => {
		liveness.stop()
		liveness.heard()
		await vi.advanceTimersByTimeAsync(20000)
		expect(probes).toBe(1)
		expect(events).toEqual([])
	})
})
