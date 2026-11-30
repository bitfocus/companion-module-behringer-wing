import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { WingTransitions } from '../transitions.js'
import { createFakeInstance, type FakeInstance } from '../../__tests__/mock/instance.js'

describe('WingTransitions', () => {
	let fake: FakeInstance
	let transitions: WingTransitions

	const sentTo = (path: string) => fake.sent.filter((s) => s.path === path).map((s) => s.value as number)

	beforeEach(() => {
		vi.useFakeTimers()
		fake = createFakeInstance()
		fake.self.config.host = '192.168.1.10'
		transitions = fake.self.transitions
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
		expect(fake.sendCommand).toHaveBeenCalledWith('/ch/1/fdr', expect.any(Number), true)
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

	it('jumps to the target when the start value is unknown', async () => {
		transitions.run('/ch/1/fdr', undefined, -5, 1000)
		await vi.advanceTimersByTimeAsync(2000)
		expect(fake.sent).toEqual([{ path: '/ch/1/fdr', value: -5 }])
	})

	it('sends nothing while no host is configured', async () => {
		fake.self.config.host = ''
		transitions.run('/ch/1/fdr', -30, 0, 0)
		transitions.run('/ch/2/fdr', -30, 0, 500)
		await vi.advanceTimersByTimeAsync(1000)
		expect(fake.sent).toEqual([])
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

		// -oo (-140/-144 dB) maps below fader position 0, so the first steps are sent as -Infinity
		it.fails('keeps every step of a fade up from -oo within the fader range', async () => {
			transitions.run('/ch/1/fdr', -144, 0, 1000)
			await vi.advanceTimersByTimeAsync(2000)
			for (const step of sentTo('/ch/1/fdr')) {
				expect(step).toBeGreaterThanOrEqual(-144)
				expect(step).toBeLessThanOrEqual(10)
			}
		})
	})
})
