import { beforeEach, describe, expect, it } from 'vitest'
import { FeedbackId } from '../utils.js'
import { createFakeInstance, type FakeInstance } from '../../__tests__/mock/instance.js'
import { getFeedback, type FeedbackRunner } from './helpers.js'

describe('Processing On feedback', () => {
	let fake: FakeInstance
	let fb: FeedbackRunner

	beforeEach(() => {
		fake = createFakeInstance()
		fb = getFeedback(fake, FeedbackId.ProcessingOn)
	})

	const set = (path: string, value: number) => fake.state.set(path, [{ type: 'i', value }])

	it('reads the EQ switch of a channel', async () => {
		set('/ch/1/eq/on', 1)
		expect(await fb.run({ sel: '/ch/1', process: 'eq' })).toBe(true)
		set('/ch/1/eq/on', 0)
		expect(await fb.run({ sel: '/ch/1', process: 'eq' })).toBe(false)
	})

	// Paths from the WING Remote Protocols doc, V3.0.5-1, pp. 41-50
	it.each([
		['/ch/2', 'gate', '/ch/2/gate/on'],
		['/ch/2', 'dynamics', '/ch/2/dyn/on'],
		['/aux/3', 'dynamics', '/aux/3/dyn/on'],
		['/bus/4', 'dynamics', '/bus/4/dyn/on'],
		['/mtx/5', 'dynamics', '/mtx/5/dyn/on'],
		['/main/1', 'dynamics', '/main/1/dyn/on'],
		['/aux/3', 'eq', '/aux/3/eq/on'],
		['/bus/4', 'eq', '/bus/4/eq/on'],
		['/mtx/5', 'eq', '/mtx/5/eq/on'],
		['/main/1', 'eq', '/main/1/eq/on'],
		['/ch/2', 'lowCut', '/ch/2/flt/lc'],
		['/ch/2', 'highCut', '/ch/2/flt/hc'],
		['/ch/2', 'phase', '/ch/2/in/set/inv'],
		['/aux/3', 'phase', '/aux/3/in/set/inv'],
		['/bus/4', 'phase', '/bus/4/in/set/inv'],
		['/mtx/5', 'phase', '/mtx/5/in/set/inv'],
		['/main/1', 'phase', '/main/1/in/set/inv'],
		['/ch/2', 'phantom', '/ch/2/in/set/$vph'],
		['/aux/3', 'phantom', '/aux/3/in/set/$vph'],
	])('%s %s follows %s', async (sel, process, path) => {
		expect(await fb.run({ sel, process })).toBe(false)
		expect(fake.subscriptions.getFeedbacks(path)).toEqual([FeedbackId.ProcessingOn])
		expect(fake.ensureLoaded).toHaveBeenCalledWith(path)
		set(path, 1)
		expect(await fb.run({ sel, process })).toBe(true)
	})

	it('moves its subscription when the process changes', async () => {
		await fb.run({ sel: '/ch/1', process: 'gate' })
		await fb.run({ sel: '/ch/1', process: 'phantom' }, { sel: '/ch/1', process: 'gate' })
		expect(fake.subscriptions.getFeedbacks('/ch/1/gate/on')).toEqual([])
		expect(fake.subscriptions.getFeedbacks('/ch/1/in/set/$vph')).toEqual([FeedbackId.ProcessingOn])
	})

	it.each([
		['/aux/1', 'gate'],
		['/bus/1', 'gate'],
		['/mtx/1', 'gate'],
		['/main/1', 'gate'],
		['/aux/1', 'lowCut'],
		['/bus/1', 'highCut'],
		['/bus/1', 'phantom'],
		['/mtx/1', 'phantom'],
		['/main/1', 'phantom'],
		['/dca/1', 'eq'],
		['not a strip', 'eq'],
		['/ch/1', 'reverb'],
	])('%s %s reads as false, subscribes to nothing and warns once', async (sel, process) => {
		expect(await fb.run({ sel, process })).toBe(false)
		expect(await fb.run({ sel, process })).toBe(false)
		expect(fake.ensureLoaded).not.toHaveBeenCalled()
		expect(fake.logger.warn).toHaveBeenCalledTimes(1)
	})

	it('warns again for a different unsupported choice, and after a supported one', async () => {
		await fb.run({ sel: '/aux/1', process: 'gate' })
		await fb.run({ sel: '/bus/1', process: 'gate' })
		expect(fake.logger.warn).toHaveBeenCalledTimes(2)
		await fb.run({ sel: '/ch/1', process: 'gate' })
		await fb.run({ sel: '/bus/1', process: 'gate' })
		expect(fake.logger.warn).toHaveBeenCalledTimes(3)
	})

	it('warns once per feedback instance', async () => {
		await fb.run({ sel: '/aux/1', process: 'gate' }, null, 'a')
		await fb.run({ sel: '/aux/1', process: 'gate' }, null, 'b')
		await fb.run({ sel: '/aux/1', process: 'gate' }, null, 'a')
		expect(fake.logger.warn).toHaveBeenCalledTimes(2)
	})

	// Companion resolves expressions before the callback; they may pad the index
	it('accepts a strip built by an expression', async () => {
		set('/ch/7/gate/on', 1)
		expect(await fb.run({ sel: '/ch/07', process: 'gate' })).toBe(true)
	})
})
