import { beforeEach, describe, expect, it } from 'vitest'
import { captureLogs } from '../../__tests__/log-capture.js'
import { FeedbackId } from '../utils.js'
import { createFakeInstance, type FakeInstance } from '../../__tests__/mock/instance.js'
import { getFeedback, type FeedbackRunner } from './helpers.js'

const logs = captureLogs()

describe('Fader Level feedback', () => {
	let fake: FakeInstance
	let fb: FeedbackRunner

	beforeEach(() => {
		fake = createFakeInstance()
		fb = getFeedback(fake, FeedbackId.FaderLevel)
	})

	it.each([
		['/ch/1', '/ch/1/fdr'],
		['/dca/2', '/dca/2/fdr'],
		['/mtx/3/dir', '/mtx/3/dir/lvl'],
		['/cfg/mon/1', '/cfg/mon/1/lvl'],
	])('subscribes %s to %s', async (sel, path) => {
		await fb.run({ sel, comparison: 'gt', level: 0 })
		expect(fake.feedbackPaths.getFeedbacks(path)).toEqual([FeedbackId.FaderLevel])
		expect(fake.ensureLoaded).toHaveBeenCalledWith(path)
	})

	it.each([
		['eq', -10, true],
		['eq', -10.04, true],
		['eq', -10.1, false],
		['ne', -10.1, true],
		['gt', -10, false],
		['gt', -11, true],
		['ge', -10, true],
		['lt', -10, false],
		['lt', -9, true],
		['le', -10, true],
	])('compares a -10 dB fader %s %d as %s', async (comparison, level, expected) => {
		fake.state.set('/ch/1/fdr', [{ type: 'f', value: -10 }])
		expect(await fb.run({ sel: '/ch/1', comparison, level })).toBe(expected)
	})

	it('treats a fully closed fader as equal to any level at or below the floor', async () => {
		fake.state.set('/ch/1/fdr', [{ type: 's', value: '-oo' }])
		expect(await fb.run({ sel: '/ch/1', comparison: 'eq', level: -144 })).toBe(true)
		expect(await fb.run({ sel: '/ch/1', comparison: 'lt', level: -100 })).toBe(true)
		expect(await fb.run({ sel: '/ch/1', comparison: 'gt', level: -144 })).toBe(false)
	})

	it('is false while the desk value is unknown', async () => {
		expect(await fb.run({ sel: '/ch/1', comparison: 'lt', level: 0 })).toBe(false)
	})

	it.each([
		[0, true],
		[0.04, true],
		[-0.05, true],
		[-0.1, false],
		[0.1, false],
	])('reads a %d dB fader as at unity: %s', async (value, expected) => {
		fake.state.set('/ch/1/fdr', [{ type: 'f', value }])
		expect(await fb.run({ sel: '/ch/1', comparison: 'unity', level: -50 })).toBe(expected)
	})

	it.each([
		[{ type: 's', value: '-oo' }, true],
		[{ type: 'f', value: -144 }, true],
		[{ type: 'f', value: -139.9 }, false],
		[{ type: 'f', value: 0 }, false],
	] as const)('reads %o as at -oo: %s', async (arg, expected) => {
		fake.state.set('/ch/1/fdr', [arg])
		expect(await fb.run({ sel: '/ch/1', comparison: 'down', level: 0 })).toBe(expected)
	})
})

describe('Send Level feedback', () => {
	let fake: FakeInstance
	let fb: FeedbackRunner

	beforeEach(() => {
		fake = createFakeInstance()
		fb = getFeedback(fake, FeedbackId.SendLevel)
	})

	it.each([
		['/ch/1', '/bus/2', '/ch/1/send/2/lvl'],
		['/ch/3', '/mtx/4', '/ch/3/send/MX4/lvl'],
		['/main/1', '/mtx/2', '/main/1/send/MX2/lvl'],
	])('subscribes %s -> %s to %s', async (src, dest, path) => {
		await fb.run({ src, dest, comparison: 'gt', level: 0 })
		expect(fake.feedbackPaths.getFeedbacks(path)).toEqual([FeedbackId.SendLevel])
	})

	it('compares the send level', async () => {
		fake.state.set('/ch/1/send/2/lvl', [{ type: 'f', value: -5 }])
		expect(await fb.run({ src: '/ch/1', dest: '/bus/2', comparison: 'gt', level: -6 })).toBe(true)
		expect(await fb.run({ src: '/ch/1', dest: '/bus/2', comparison: 'gt', level: -4 })).toBe(false)
	})

	it('tests a send at unity and at -oo without a level', async () => {
		const send = { src: '/ch/1', dest: '/bus/2' }
		fake.state.set('/ch/1/send/2/lvl', [{ type: 'f', value: 0 }])
		expect(await fb.run({ ...send, comparison: 'unity' })).toBe(true)
		expect(await fb.run({ ...send, comparison: 'down' })).toBe(false)
		fake.state.set('/ch/1/send/2/lvl', [{ type: 's', value: '-oo' }])
		expect(await fb.run({ ...send, comparison: 'unity' })).toBe(false)
		expect(await fb.run({ ...send, comparison: 'down' })).toBe(true)
	})

	it('is false and warns for a Main source to a non-matrix destination', async () => {
		const invalid = { src: '/main/1', dest: '/bus/2', comparison: 'gt', level: -144 }
		expect(await fb.run(invalid)).toBe(false)
		expect(fake.ensureLoaded).not.toHaveBeenCalled()
		expect(logs.warn).toHaveBeenCalledWith('Send Main 1 → Bus 2 skipped: no such send')
	})
})
