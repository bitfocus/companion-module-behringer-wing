import { beforeEach, describe, expect, it } from 'vitest'
import { encodeOscArgument, OscActionId } from '../osc.js'
import { setupActions, type ActionHarness } from './helpers.js'

describe('encodeOscArgument', () => {
	it.each([
		['none', 'ignored', { argument: undefined, preferFloat: false }],
		['auto', '-3.5', { argument: -3.5, preferFloat: true }],
		['auto', '1', { argument: 1, preferFloat: true }],
		['auto', ' 2 ', { argument: 2, preferFloat: true }],
		['auto', 'Vox', { argument: 'Vox', preferFloat: false }],
		['auto', '12abc', { argument: '12abc', preferFloat: false }],
		['auto', '', { argument: undefined, preferFloat: false }],
		['auto', '  ', { argument: undefined, preferFloat: false }],
		['int', '-1', { argument: -1, preferFloat: false }],
		['int', '-3.5', { argument: -3, preferFloat: false }],
		['float', '-3.5', { argument: -3.5, preferFloat: true }],
		['float', '1', { argument: 1, preferFloat: true }],
		['string', '12', { argument: '12', preferFloat: false }],
		['string', '', { argument: '', preferFloat: false }],
	] as const)('%s %j', (type, value, expected) => {
		expect(encodeOscArgument(type, value)).toEqual(expected)
	})

	it.each([
		['int', 'abc'],
		['int', ''],
		['float', 'abc'],
		['float', ''],
	] as const)('rejects %s %j as not a number', (type, value) => {
		expect(encodeOscArgument(type, value)).toEqual({ warning: expect.stringContaining('not a number') })
	})
})

describe('Send OSC', () => {
	let h: ActionHarness

	beforeEach(() => {
		h = setupActions()
	})

	it('sends each argument type with the right OSC type', async () => {
		await h.run(OscActionId.SendOsc, { path: '/ch/1/fdr', type: 'none', value: '' })
		await h.run(OscActionId.SendOsc, { path: '/ch/1/fdr', type: 'auto', value: '-3.5' })
		await h.run(OscActionId.SendOsc, { path: '/ch/1/fdr', type: 'float', value: '-3.5' })
		await h.run(OscActionId.SendOsc, { path: '/ch/1/mute', type: 'int', value: '-1' })
		await h.run(OscActionId.SendOsc, { path: '/ch/1/name', type: 'auto', value: 'Vox' })
		await h.run(OscActionId.SendOsc, { path: '/ch/1/name', type: 'string', value: '12' })
		expect(h.fake.sendCommand.mock.calls).toEqual([
			['/ch/1/fdr', undefined, false],
			['/ch/1/fdr', -3.5, true],
			['/ch/1/fdr', -3.5, true],
			['/ch/1/mute', -1, false],
			['/ch/1/name', 'Vox', false],
			['/ch/1/name', '12', false],
		])
	})

	it('accepts the hash form of a path', async () => {
		await h.run(OscActionId.SendOsc, { path: '/#f50f69f8', type: 'none' })
		expect(h.fake.sent).toEqual([{ path: '/#f50f69f8', value: undefined }])
	})

	it.each(['', '   ', 'ch/1/fdr'])('warns and sends nothing for the path %j', async (path) => {
		await h.run(OscActionId.SendOsc, { path, type: 'float', value: '1' })
		expect(h.fake.sent).toEqual([])
		expect(h.fake.logger.warn).toHaveBeenCalledTimes(1)
	})

	it.each(['int', 'float'])('warns and sends nothing for a non-numeric %s', async (type) => {
		await h.run(OscActionId.SendOsc, { path: '/ch/1/fdr', type, value: 'loud' })
		expect(h.fake.sent).toEqual([])
		expect(h.fake.logger.warn).toHaveBeenCalledTimes(1)
	})

	it('replaces the three Send Command actions', () => {
		expect(h.actions['send-command']).toBeUndefined()
		expect(h.actions['send-command-with-number']).toBeUndefined()
		expect(h.actions['send-command-with-string']).toBeUndefined()
	})
})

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
