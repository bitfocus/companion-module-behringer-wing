import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { captureLogs } from '../../__tests__/log-capture.js'
import { FeedbackId } from '../utils.js'
import { createFakeInstance, type FakeInstance } from '../../__tests__/mock/instance.js'
import { getFeedback, type FeedbackRunner } from './helpers.js'

const logs = captureLogs()

describe('Clip feedback', () => {
	let fake: FakeInstance
	let fb: FeedbackRunner

	beforeEach(() => {
		vi.useFakeTimers()
		fake = createFakeInstance()
		fb = getFeedback(fake, FeedbackId.Clip)
	})

	afterEach(() => {
		vi.useRealTimers()
	})

	const options = { sel: '/ch/1', meter: 'in', threshold: -0.5, hold: 1000 }
	const level = (db: number) => {
		fake.setMeter('ch1_meter_in_l', db)
		fake.setMeter('ch1_meter_in_r', db)
	}

	it('is true once the level reaches the threshold', async () => {
		level(-1)
		expect(await fb.run(options)).toBe(false)
		level(-0.5)
		expect(await fb.run(options)).toBe(true)
	})

	it('starts the hold at the first check below the threshold, however long the clip lasted', async () => {
		level(0)
		expect(await fb.run(options)).toBe(true)
		await vi.advanceTimersByTimeAsync(1500)
		expect(vi.getTimerCount()).toBe(0)
		level(-20)
		expect(await fb.run(options)).toBe(true)
		await vi.advanceTimersByTimeAsync(999)
		expect(await fb.run(options)).toBe(true)
		expect(fake.checkFeedbacksById).not.toHaveBeenCalled()
		await vi.advanceTimersByTimeAsync(1)
		expect(fake.checkFeedbacksById).toHaveBeenCalledExactlyOnceWith('feedback-1')
		expect(await fb.run(options)).toBe(false)
	})

	it('clears the hold on a new peak and starts it over at the next drop', async () => {
		level(0)
		await fb.run(options)
		level(-20)
		await fb.run(options)
		await vi.advanceTimersByTimeAsync(600)
		level(1)
		expect(await fb.run(options)).toBe(true)
		expect(vi.getTimerCount()).toBe(0)
		await vi.advanceTimersByTimeAsync(2000)
		level(-20)
		expect(await fb.run(options)).toBe(true)
		await vi.advanceTimersByTimeAsync(999)
		expect(await fb.run(options)).toBe(true)
		await vi.advanceTimersByTimeAsync(1)
		expect(await fb.run(options)).toBe(false)
	})

	it('drops the hold when the feedback moves to another strip', async () => {
		level(0)
		await fb.run(options)
		level(-20)
		await fb.run(options)
		expect(await fb.run({ ...options, sel: '/ch/2' }, options)).toBe(false)
		expect(vi.getTimerCount()).toBe(0)
		expect(await fb.run(options, { ...options, sel: '/ch/2' })).toBe(false)
	})

	it('drops at once with no hold time', async () => {
		level(0)
		expect(await fb.run({ ...options, hold: 0 })).toBe(true)
		level(-20)
		expect(await fb.run({ ...options, hold: 0 })).toBe(false)
		expect(vi.getTimerCount()).toBe(0)
	})

	it('holds each feedback on its own', async () => {
		level(0)
		await fb.run(options, null, 'feedback-1')
		level(-20)
		expect(await fb.run(options, null, 'feedback-2')).toBe(false)
		expect(await fb.run(options, null, 'feedback-1')).toBe(true)
	})

	it('clears its hold and withdraws its meter request when unsubscribed', async () => {
		level(0)
		await fb.run(options)
		expect(fake.meterRequests.at(-1)).toEqual([{ kind: 'ch', index: 1 }])
		await fb.unsubscribe(options)
		expect(fake.meterRequests.at(-1)).toEqual([])
		expect(vi.getTimerCount()).toBe(0)
		level(-20)
		expect(await fb.run(options)).toBe(false)
	})

	it('is false before any meter packet arrived', async () => {
		expect(await fb.run(options)).toBe(false)
		expect(logs.warn).not.toHaveBeenCalled()
	})
})
