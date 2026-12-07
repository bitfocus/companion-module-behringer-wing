import { beforeEach, describe, expect, it, vi } from 'vitest'
import { MeterWatchers } from '../watchers.js'
import type { MeterStrip } from '../plan.js'

describe('MeterWatchers', () => {
	let request: ReturnType<typeof vi.fn<(strips: MeterStrip[]) => void>>
	let recheck: ReturnType<typeof vi.fn<(...ids: string[]) => void>>
	let levels: Map<string, number>
	let watchers: MeterWatchers

	beforeEach(() => {
		request = vi.fn<(strips: MeterStrip[]) => void>()
		recheck = vi.fn<(...ids: string[]) => void>()
		levels = new Map()
		watchers = new MeterWatchers({ request, recheck, level: (id) => levels.get(id) })
	})

	it('requests the strips of every watching feedback once, sorted', () => {
		watchers.watch('fb-1', { kind: 'bus', index: 2 })
		watchers.watch('fb-2', { kind: 'ch', index: 5 })
		watchers.watch('fb-3', { kind: 'bus', index: 2 })
		expect(request).toHaveBeenLastCalledWith([
			{ kind: 'ch', index: 5 },
			{ kind: 'bus', index: 2 },
		])
	})

	it('keeps a strip requested until its last feedback stops watching', () => {
		watchers.watch('fb-1', { kind: 'ch', index: 1 })
		watchers.watch('fb-2', { kind: 'ch', index: 1 })
		watchers.watch('fb-1', undefined)
		expect(request).toHaveBeenLastCalledWith([{ kind: 'ch', index: 1 }])
		watchers.watch('fb-2', undefined)
		expect(request).toHaveBeenLastCalledWith([])
		expect(watchers.strips()).toEqual([])
	})

	it('moves a feedback to its new strip', () => {
		watchers.watch('fb-1', { kind: 'ch', index: 1 })
		watchers.watch('fb-1', { kind: 'mtx', index: 3 })
		expect(request).toHaveBeenLastCalledWith([{ kind: 'mtx', index: 3 }])
	})

	it('asks again for nothing while the feedback keeps its strip', () => {
		watchers.watch('fb-1', { kind: 'ch', index: 1 })
		watchers.watch('fb-1', { kind: 'ch', index: 1 })
		watchers.watch('fb-2', undefined)
		expect(request).toHaveBeenCalledOnce()
	})

	it('rechecks only the feedbacks whose strip changed', () => {
		watchers.watch('fb-1', { kind: 'ch', index: 1 })
		watchers.watch('fb-2', { kind: 'ch', index: 2 })
		watchers.watch('fb-3', { kind: 'ch', index: 1 })
		watchers.levelsChanged(['ch1_meter_out_r', 'bus1_meter_in_l'])
		expect(recheck).toHaveBeenCalledExactlyOnceWith('fb-1', 'fb-3')
		watchers.levelsChanged(['bus1_meter_in_l'])
		expect(recheck).toHaveBeenCalledOnce()
	})

	it('reads levels from its source', () => {
		levels.set('ch1_meter_in_l', -12)
		expect(watchers.level('ch1_meter_in_l')).toBe(-12)
		expect(watchers.level('ch1_meter_in_r')).toBeUndefined()
	})
})
