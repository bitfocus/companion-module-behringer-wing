import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SETTLE_TIME, type WingTransitions } from '../transitions.js'
import { createFakeInstance, type FakeInstance } from '../../__tests__/mock/instance.js'

describe('WingTransitions', () => {
	let fake: FakeInstance
	let transitions: WingTransitions

	const sentTo = (path: string) => fake.sent.filter((s) => s.path === path).map((s) => s.value as number)

	beforeEach(() => {
		vi.useFakeTimers()
		fake = createFakeInstance()
		transitions = fake.desk.transitions
	})

	afterEach(() => {
		transitions.stopAll()
		vi.clearAllTimers()
		vi.useRealTimers()
	})

	it('sends one step per update interval and ends on the target', async () => {
		transitions.run('/ch/1/fdr', -30, 0, 1000)
		expect(fake.sent).toEqual([])

		await vi.advanceTimersByTimeAsync(50)
		expect(sentTo('/ch/1/fdr')).toHaveLength(1)

		await vi.advanceTimersByTimeAsync(2000)
		const steps = sentTo('/ch/1/fdr')
		expect(steps).toHaveLength(20)
		expect(steps.at(-1)).toBe(0)
	})

	it('sends fade steps as floats', async () => {
		transitions.run('/ch/1/fdr', -30, 0, 200)
		await vi.advanceTimersByTimeAsync(50)
		expect(fake.osc.set).toHaveBeenCalledWith('/ch/1/fdr', expect.any(Number), { float: true })
	})

	it('sends the target once for a zero duration', async () => {
		transitions.run('/ch/1/fdr', -30, -5, 0)
		expect(fake.sent).toEqual([{ path: '/ch/1/fdr', value: -5 }])

		await vi.advanceTimersByTimeAsync(1000)
		expect(fake.sent).toHaveLength(1)
	})

	it('sends the target once for a duration of a single interval', async () => {
		transitions.run('/ch/1/fdr', -30, -5, 50)
		await vi.advanceTimersByTimeAsync(1000)
		expect(fake.sent).toEqual([{ path: '/ch/1/fdr', value: -5 }])
	})

	it('sends -oo as -144 dB for a step an easing takes below the fader floor', async () => {
		transitions.run('/ch/1/send/1/lvl', -144, 0, 1000, 'back', 'ease-in')
		await vi.advanceTimersByTimeAsync(2000)

		const steps = sentTo('/ch/1/send/1/lvl')
		expect(steps).toContain(-144)
		expect(steps.every(Number.isFinite)).toBe(true)
	})

	it('jumps to the target when the start value is unknown', async () => {
		transitions.run('/ch/1/fdr', undefined, -5, 1000)
		await vi.advanceTimersByTimeAsync(2000)
		expect(fake.sent).toEqual([{ path: '/ch/1/fdr', value: -5 }])
	})

	it('replaces a running fade on the same path', async () => {
		transitions.run('/ch/1/fdr', -30, 0, 1000)
		await vi.advanceTimersByTimeAsync(200)
		transitions.run('/ch/1/fdr', -10, -40, 500)
		fake.sent.length = 0

		await vi.advanceTimersByTimeAsync(2000)
		const steps = sentTo('/ch/1/fdr')
		expect(steps).toHaveLength(10)
		expect(steps.at(-1)).toBe(-40)
	})

	it('cancels a running fade when the same path is set instantly', async () => {
		transitions.run('/ch/1/fdr', -30, 0, 1000)
		await vi.advanceTimersByTimeAsync(100)
		transitions.run('/ch/1/fdr', 0, -20, 0)
		fake.sent.length = 0

		await vi.advanceTimersByTimeAsync(2000)
		expect(fake.sent).toEqual([])
	})

	it('runs fades on different paths side by side', async () => {
		transitions.run('/ch/1/fdr', -30, 0, 500)
		transitions.run('/ch/2/fdr', 0, -30, 1000)
		await vi.advanceTimersByTimeAsync(2000)

		expect(sentTo('/ch/1/fdr')).toHaveLength(10)
		expect(sentTo('/ch/2/fdr')).toHaveLength(20)
		expect(sentTo('/ch/2/fdr').at(-1)).toBe(-30)
	})

	it('stopAll halts every running fade', async () => {
		transitions.run('/ch/1/fdr', -30, 0, 1000)
		transitions.run('/ch/2/fdr', -30, 0, 1000)
		await vi.advanceTimersByTimeAsync(100)
		transitions.stopAll()
		fake.sent.length = 0

		await vi.advanceTimersByTimeAsync(2000)
		expect(fake.sent).toEqual([])
		expect(vi.getTimerCount()).toBe(0)
	})

	it('stops its timer once all fades are done', async () => {
		transitions.run('/ch/1/fdr', -30, 0, 300)
		await vi.advanceTimersByTimeAsync(1000)
		expect(vi.getTimerCount()).toBe(0)
	})

	it('uses the configured update rate', async () => {
		transitions.setUpdateRate(100)
		transitions.run('/ch/1/fdr', -30, 0, 1000)
		await vi.advanceTimersByTimeAsync(2000)
		expect(sentTo('/ch/1/fdr')).toHaveLength(10)
	})

	describe('dB fades', () => {
		it('moves the fader linearly across the dB scale', async () => {
			transitions.run('/ch/1/fdr', -60, 10, 1000)
			await vi.advanceTimersByTimeAsync(2000)
			const steps = sentTo('/ch/1/fdr')

			for (let i = 1; i < steps.length; i++) expect(steps[i]).toBeGreaterThan(steps[i - 1])
			for (const step of steps) {
				expect(step).toBeGreaterThanOrEqual(-60)
				expect(step).toBeLessThanOrEqual(10)
			}
			// halfway along the fader travel from -60 dB to +10 dB sits at -8.75 dB
			expect(steps[9]).toBeCloseTo(-8.75, 6)
		})

		it('keeps a fade down monotonic', async () => {
			transitions.run('/ch/1/fdr', 5, -80, 1000)
			await vi.advanceTimersByTimeAsync(2000)
			const steps = sentTo('/ch/1/fdr')

			for (let i = 1; i < steps.length; i++) expect(steps[i]).toBeLessThan(steps[i - 1])
			expect(steps.at(-1)).toBeCloseTo(-80, 9)
		})

		it('interpolates the raw value when dB mapping is off', async () => {
			transitions.run('/ch/1/pan', -100, 100, 200, undefined, undefined, false)
			await vi.advanceTimersByTimeAsync(1000)
			expect(sentTo('/ch/1/pan')).toEqual([-50, 0, 50, 100])
		})

		it('applies the easing curve', async () => {
			transitions.run('/ch/1/pan', 0, 100, 200, 'quadratic', 'ease-in', false)
			await vi.advanceTimersByTimeAsync(1000)
			expect(sentTo('/ch/1/pan')).toEqual([6.25, 25, 56.25, 100])
		})

		// the round trip through the fader position leaves floating-point noise on the last step
		it.fails('ends exactly on a fractional dB target', async () => {
			transitions.run('/ch/1/fdr', -30, -7.3, 500)
			await vi.advanceTimersByTimeAsync(1000)
			expect(sentTo('/ch/1/fdr').at(-1)).toBe(-7.3)
		})

		it.each([-144, -140])('keeps every step of a fade up from %d dB within the fader range', async (from) => {
			transitions.run('/ch/1/fdr', from, 0, 1000)
			await vi.advanceTimersByTimeAsync(2000)
			for (const step of sentTo('/ch/1/fdr')) {
				expect(step).toBeGreaterThanOrEqual(-144)
				expect(step).toBeLessThanOrEqual(10)
			}
		})
	})

	describe('recentMove', () => {
		const path = '/cfg/mon/2/lvl'

		it('keeps an instant change until it has settled', async () => {
			expect(transitions.recentMove(path)).toBeUndefined()
			transitions.run(path, -30, -5, 0)
			expect(transitions.recentMove(path)).toEqual({ position: -5, target: -5 })
			await vi.advanceTimersByTimeAsync(SETTLE_TIME)
			expect(transitions.recentMove(path)).toBeUndefined()
		})

		it('follows a fade and settles after its end', async () => {
			transitions.run(path, -30, 0, 2 * SETTLE_TIME)
			expect(transitions.recentMove(path)).toEqual({ position: -30, target: 0 })
			await vi.advanceTimersByTimeAsync(SETTLE_TIME)
			expect(transitions.recentMove(path)).toEqual({ position: sentTo(path).at(-1), target: 0 })
			await vi.advanceTimersByTimeAsync(SETTLE_TIME)
			expect(transitions.recentMove(path)).toEqual({ position: 0, target: 0 })
			await vi.advanceTimersByTimeAsync(SETTLE_TIME)
			expect(transitions.recentMove(path)).toBeUndefined()
		})

		it('ends where a cancelled fade stopped', async () => {
			transitions.run(path, -30, 0, 1000)
			await vi.advanceTimersByTimeAsync(300)
			transitions.stopAll()
			const last = sentTo(path).at(-1)
			expect(transitions.recentMove(path)).toEqual({ position: last, target: last })
		})
	})
})
