import { beforeEach, describe, expect, it } from 'vitest'
import { OscActionId } from '../osc.js'
import { setupActions, type ActionHarness } from './helpers.js'

describe('Read OSC Value', () => {
	let h: ActionHarness

	beforeEach(() => {
		h = setupActions()
	})

	it('gets the path and returns the reply', async () => {
		h.fake.getAndWait.mockImplementation(async (path) => {
			h.fake.state.set(path, [
				{ type: 's', value: '-3.0' },
				{ type: 'f', value: 0.68 },
				{ type: 'f', value: -3 },
			])
			return true
		})

		await expect(h.run(OscActionId.ReadOscValue, { path: '/ch/1/fdr' })).resolves.toBe(-3)
		expect(h.fake.getAndWait.mock.calls).toEqual([['/ch/1/fdr']])
	})

	it('returns text when the value has no number', async () => {
		h.fake.setDesk('/ch/1/name', 'Kick')
		await expect(h.run(OscActionId.ReadOscValue, { path: '/ch/1/name' })).resolves.toBe('Kick')
	})

	it('returns the stored value with a warning when the console does not answer', async () => {
		h.fake.setDesk('/ch/1/fdr', -10)
		h.fake.getAndWait.mockResolvedValue(false)

		await expect(h.run(OscActionId.ReadOscValue, { path: '/ch/1/fdr' })).resolves.toBe(-10)
		expect(h.fake.logger.warn).toHaveBeenCalledOnce()
	})

	it('returns null when the console does not answer and nothing is stored', async () => {
		h.fake.getAndWait.mockResolvedValue(false)
		await expect(h.run(OscActionId.ReadOscValue, { path: '/ch/1/fdr' })).resolves.toBeNull()
	})

	it.each(['', 'ch/1/fdr'])('sends nothing and warns for the invalid path %j', async (path) => {
		await expect(h.run(OscActionId.ReadOscValue, { path })).resolves.toBeNull()
		expect(h.fake.getAndWait).not.toHaveBeenCalled()
		expect(h.fake.logger.warn).toHaveBeenCalledOnce()
	})
})
