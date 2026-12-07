import { beforeEach, describe, expect, it } from 'vitest'
import { captureLogs } from '../../__tests__/log-capture.js'
import { FeedbackId } from '../utils.js'
import { createFakeInstance, type FakeInstance } from '../../__tests__/mock/instance.js'
import { getFeedback, type FeedbackRunner } from './helpers.js'

const logs = captureLogs()

describe('Signal Present feedback', () => {
	let fake: FakeInstance
	let fb: FeedbackRunner

	beforeEach(() => {
		fake = createFakeInstance()
		fb = getFeedback(fake, FeedbackId.SignalPresent)
	})

	const options = { sel: '/ch/3', meter: 'out', threshold: -40 }

	it('is true while either side of the chosen meter is above the threshold', async () => {
		fake.setMeter('ch3_meter_out_l', -90)
		fake.setMeter('ch3_meter_out_r', -39.5)
		expect(await fb.run(options)).toBe(true)
		fake.setMeter('ch3_meter_out_r', -40)
		expect(await fb.run(options)).toBe(false)
		fake.setMeter('ch3_meter_out_l', -12)
		expect(await fb.run(options)).toBe(true)
	})

	it('reads the input meter when asked to', async () => {
		fake.setMeter('ch3_meter_out_l', -6)
		fake.setMeter('ch3_meter_in_r', -60)
		expect(await fb.run({ ...options, meter: 'in' })).toBe(false)
		fake.setMeter('ch3_meter_in_r', -20)
		expect(await fb.run({ ...options, meter: 'in' })).toBe(true)
	})

	it('is false before any meter packet arrived', async () => {
		expect(await fb.run(options)).toBe(false)
	})

	it('is false at the floor that a lost Meter Stream leaves, even with the lowest threshold', async () => {
		fake.setMeter('ch3_meter_out_l', -90)
		fake.setMeter('ch3_meter_out_r', -90)
		expect(await fb.run({ ...options, threshold: -90 })).toBe(false)
	})

	it('watches the strip it reads and stops when unsubscribed', async () => {
		await fb.run({ ...options, sel: '/bus/4' })
		expect(fake.meterRequests.at(-1)).toEqual([{ kind: 'bus', index: 4 }])
		await fb.unsubscribe({ ...options, sel: '/bus/4' })
		expect(fake.meterRequests.at(-1)).toEqual([])
	})

	it('moves its request when the selection changes', async () => {
		await fb.run(options)
		await fb.run({ ...options, sel: '/main/2' }, options)
		expect(fake.meterRequests.at(-1)).toEqual([{ kind: 'main', index: 2 }])
	})

	it('reads a zero-padded strip id', async () => {
		fake.setMeter('aux7_meter_out_l', -10)
		expect(await fb.run({ ...options, sel: '/aux/07' })).toBe(true)
	})

	it('warns once and requests nothing for a strip without meters', async () => {
		await fb.run(options)
		expect(await fb.run({ ...options, sel: '/dca/1' })).toBe(false)
		expect(await fb.run({ ...options, sel: '/dca/1' })).toBe(false)
		expect(fake.meterRequests.at(-1)).toEqual([])
		expect(logs.warn).toHaveBeenCalledExactlyOnceWith('Signal Present: "/dca/1" has no meter')
	})
})
