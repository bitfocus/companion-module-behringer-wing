import { beforeEach, describe, expect, it } from 'vitest'
import { captureLogs } from '../../__tests__/log-capture.js'
import { CommonActions } from '../common.js'
import { setupActions, type ActionHarness } from './helpers.js'

const logs = captureLogs()

describe('EQ band actions', () => {
	let h: ActionHarness

	beforeEach(() => {
		h = setupActions()
	})

	const values = { gain: 3, frequency: 120, q: 2 }

	describe('Set EQ Band', () => {
		it.each([
			['/ch/1', 'l', 'gain', '/ch/1/eq/lg', 3],
			['/aux/2', '4', 'frequency', '/aux/2/eq/4f', 120],
			['/bus/3', '6', 'q', '/bus/3/eq/6q', 2],
			['/mtx/1', 'h', 'frequency', '/mtx/1/eq/hf', 120],
			['/main/1', 'l', 'gain', '/main/1/eq/lg', 3],
		])('sets %s band %s %s', async (sel, band, parameter, path, value) => {
			await h.run(CommonActions.SetEqBand, { sel, band, parameter, ...values })
			expect(h.fake.sent).toEqual([{ path, value }])
		})

		it.each([
			['frequency', '/ch/40/eq/1f', 8030],
			['gain', '/bus/16/eq/2g', 3],
		])('sends a whole-number %s as a float', async (parameter, path, value) => {
			const sel = path.slice(0, path.indexOf('/eq'))
			await h.run(CommonActions.SetEqBand, { sel, band: path.at(-2), parameter, ...values, [parameter]: value })
			expect(h.fake.osc.set).toHaveBeenCalledWith(path, value, { float: true })
		})

		it('skips bands 5 and 6 on a channel, which has only four, and warns', async () => {
			await h.run(CommonActions.SetEqBand, { sel: '/ch/1', band: '5', parameter: 'gain', ...values })
			expect(h.fake.sent).toEqual([])
			expect(logs.warn).toHaveBeenCalledTimes(1)
		})

		it('keeps the value inside the range of the parameter', async () => {
			await h.run(CommonActions.SetEqBand, { sel: '/main/1', band: '1', parameter: 'gain', gain: 20 })
			expect(h.fake.sent).toEqual([{ path: '/main/1/eq/1g', value: 15 }])
		})

		it('loads the band parameter it sets', async () => {
			await h.subscribe(CommonActions.SetEqBand, { sel: '/mtx/2', band: 'h', parameter: 'frequency' })
			expect(h.fake.osc.read).toHaveBeenCalledWith('/mtx/2/eq/hf')
		})
	})

	describe('Adjust EQ Band', () => {
		it('moves the gain by the given dB', async () => {
			h.fake.setDesk('/bus/1/eq/2g', -3)
			await h.run(CommonActions.DeltaEqBand, { sel: '/bus/1', band: '2', parameter: 'gain', gain: 1.5 })
			expect(h.fake.sent).toEqual([{ path: '/bus/1/eq/2g', value: -1.5 }])
		})

		it('sends a whole-number result as a float', async () => {
			h.fake.setDesk('/bus/1/eq/2g', 0)
			await h.run(CommonActions.DeltaEqBand, { sel: '/bus/1', band: '2', parameter: 'gain', gain: 3 })
			expect(h.fake.osc.set).toHaveBeenCalledWith('/bus/1/eq/2g', 3, { float: true })
		})

		it('moves the frequency by octaves from the value the console reported', async () => {
			h.fake.setDesk('/mtx/1/eq/hf', '12k00')
			await h.run(CommonActions.DeltaEqBand, { sel: '/mtx/1', band: 'h', parameter: 'frequency', frequency: -1 })
			await h.run(CommonActions.DeltaEqBand, { sel: '/mtx/1', band: 'h', parameter: 'frequency', frequency: -1 })
			expect(h.fake.sent).toEqual([
				{ path: '/mtx/1/eq/hf', value: 6000 },
				{ path: '/mtx/1/eq/hf', value: 3000 },
			])
		})

		it('moves the Q and stops at the end of its range', async () => {
			h.fake.setDesk('/main/1/eq/lq', 9.5)
			await h.run(CommonActions.DeltaEqBand, { sel: '/main/1', band: 'l', parameter: 'q', q: 1 })
			expect(h.fake.sent).toEqual([{ path: '/main/1/eq/lq', value: 10 }])
		})

		it('sends nothing while the current value is unknown', async () => {
			await h.run(CommonActions.DeltaEqBand, { sel: '/main/1', band: 'l', parameter: 'gain', gain: 1 })
			expect(h.fake.sent).toEqual([])
		})

		it('loads the band parameter it adjusts', async () => {
			await h.subscribe(CommonActions.DeltaEqBand, { sel: '/main/2', band: 'l', parameter: 'frequency' })
			expect(h.fake.osc.read).toHaveBeenCalledWith('/main/2/eq/lf')
		})
	})
})
