import { beforeEach, describe, expect, it, vi } from 'vitest'
import { captureLogs } from '../../__tests__/log-capture.js'
import { encodeOscArgument, OscActionId } from '../osc.js'
import { CommonActions } from '../common.js'
import { instant, setupActions, type ActionHarness } from './helpers.js'

const logs = captureLogs()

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

	it.each(['f', '', 'Float'])('rejects the unknown type %j', (type) => {
		expect(encodeOscArgument(type, '1')).toEqual({ warning: `unknown argument type '${type}'` })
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
		expect(h.fake.osc.read.mock.calls).toEqual([['/ch/1/fdr']])
		expect(h.fake.osc.set.mock.calls).toEqual([
			['/ch/1/fdr', -3.5, { float: true }],
			['/ch/1/fdr', -3.5, { float: true }],
			['/ch/1/mute', -1],
			['/ch/1/name', 'Vox'],
			['/ch/1/name', '12'],
		])
	})

	it('accepts the hash form of a path', async () => {
		await h.run(OscActionId.SendOsc, { path: '/#f50f69f8', type: 'none' })
		expect(h.fake.osc.read.mock.calls).toEqual([['/#f50f69f8']])
	})

	it.each(['', '   ', 'ch/1/fdr'])('warns and sends nothing for the path %j', async (path) => {
		await h.run(OscActionId.SendOsc, { path, type: 'float', value: '1' })
		expect(h.fake.sent).toEqual([])
		expect(logs.warn).toHaveBeenCalledTimes(1)
	})

	it.each(['int', 'float'])('warns and sends nothing for a non-numeric %s', async (type) => {
		await h.run(OscActionId.SendOsc, { path: '/ch/1/fdr', type, value: 'loud' })
		expect(h.fake.sent).toEqual([])
		expect(logs.warn).toHaveBeenCalledTimes(1)
	})

	it('warns and sends nothing for an unknown argument type', async () => {
		await h.run(OscActionId.SendOsc, { path: '/ch/1/fdr', type: 'f', value: '1' })
		expect(h.fake.sent).toEqual([])
		expect(logs.warn).toHaveBeenCalledExactlyOnceWith("Send OSC to /ch/1/fdr skipped: unknown argument type 'f'")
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
		h.fake.osc.read.mockImplementation(async (path) => {
			h.fake.state.set(path, [
				{ type: 's', value: '-3.0' },
				{ type: 'f', value: 0.68 },
				{ type: 'f', value: -3 },
			])
			return true
		})

		await expect(h.run(OscActionId.ReadOscValue, { path: '/ch/1/fdr' })).resolves.toBe(-3)
		expect(h.fake.osc.read.mock.calls).toEqual([['/ch/1/fdr']])
	})

	it('returns text when the value has no number', async () => {
		h.fake.setDesk('/ch/1/name', 'Kick')
		await expect(h.run(OscActionId.ReadOscValue, { path: '/ch/1/name' })).resolves.toBe('Kick')
	})

	it('returns the stored value with a warning when the console does not answer', async () => {
		h.fake.setDesk('/ch/1/fdr', -10)
		h.fake.osc.read.mockResolvedValue(false)

		await expect(h.run(OscActionId.ReadOscValue, { path: '/ch/1/fdr' })).resolves.toBe(-10)
		expect(logs.warn).toHaveBeenCalledOnce()
	})

	it('returns null when the console does not answer and nothing is stored', async () => {
		h.fake.osc.read.mockResolvedValue(false)
		await expect(h.run(OscActionId.ReadOscValue, { path: '/ch/1/fdr' })).resolves.toBeNull()
	})

	it.each(['', 'ch/1/fdr'])('sends nothing and warns for the invalid path %j', async (path) => {
		await expect(h.run(OscActionId.ReadOscValue, { path })).resolves.toBeNull()
		expect(h.fake.osc.read).not.toHaveBeenCalled()
		expect(logs.warn).toHaveBeenCalledOnce()
	})
})

describe('Set OSC Value family', () => {
	let h: ActionHarness

	beforeEach(() => {
		h = setupActions()
	})

	const warned = (text: string) =>
		logs.warn.mock.calls.some(([message]) => typeof message === 'string' && message.includes(text))

	it('Set sends the number as a float without clamping and remembers it', async () => {
		await h.run(OscActionId.SetOscValue, { path: '/ch/1/fdr', value: 25, ...instant })
		expect(h.fake.osc.set.mock.calls).toEqual([['/ch/1/fdr', 25, { float: true }]])
		expect(h.fake.state.get('/ch/1/fdr')).toEqual([{ type: 'f', value: 25 }])
	})

	it('Set fades linearly in the value units', async () => {
		vi.useFakeTimers()
		try {
			h.fake.setDesk('/ch/1/pan', -100)
			await h.run(OscActionId.SetOscValue, {
				path: '/ch/1/pan',
				value: 100,
				fadeDuration: 1000,
				fadeAlgorithm: 'linear',
				fadeType: 'ease-in-out',
			})
			await vi.advanceTimersByTimeAsync(1100)
			const values = h.fake.sent.map((s) => s.value as number)
			expect(values.at(-1)).toBe(100)
			// Linear in units: the midpoint step lands near 0, where a dB mapping would not
			const mid = values[Math.floor(values.length / 2)]
			expect(Math.abs(mid)).toBeLessThan(20)
		} finally {
			vi.useRealTimers()
		}
	})

	it('Set warns and sends nothing for an invalid path', async () => {
		await h.run(OscActionId.SetOscValue, { path: 'ch/1/fdr', value: 0, ...instant })
		expect(h.fake.sent).toEqual([])
		expect(logs.warn).toHaveBeenCalledOnce()
	})

	it('Learn fills the value from the stored number, never from text', async () => {
		h.fake.state.set('/ch/1/fdr', [
			{ type: 's', value: '-3.0' },
			{ type: 'f', value: 0.68 },
			{ type: 'f', value: -3 },
		])
		await expect(h.learn(OscActionId.SetOscValue, { path: '/ch/1/fdr' })).resolves.toEqual({
			value: -3,
		})
		h.fake.setDesk('/ch/1/name', '12')
		await expect(h.learn(OscActionId.SetOscValue, { path: '/ch/1/name' })).resolves.toBeUndefined()
	})

	it('Adjust then Undo returns to the start', async () => {
		h.fake.setDesk('/ch/1/in/set/trim', 2)
		await h.run(OscActionId.AdjustOscValue, { path: '/ch/1/in/set/trim', delta: 1.5 })
		await h.run(OscActionId.UndoOscAdjust, { path: '/ch/1/in/set/trim', ...instant })
		expect(h.fake.osc.set.mock.calls).toEqual([
			['/ch/1/in/set/trim', 3.5, { float: true }],
			['/ch/1/in/set/trim', 2, { float: true }],
		])
		expect(h.fake.osc.read.mock.calls).toEqual([['/ch/1/in/set/trim']])
	})

	it('Adjust with nothing stored gets the value first, then what the console kept', async () => {
		h.fake.osc.read.mockImplementation(async (path) => {
			h.fake.setDesk(path, -10)
			return true
		})
		await h.run(OscActionId.AdjustOscValue, { path: '/ch/1/fdr', delta: -2 })
		expect(h.fake.osc.read.mock.calls).toEqual([['/ch/1/fdr'], ['/ch/1/fdr']])
		expect(h.fake.osc.set.mock.calls).toEqual([['/ch/1/fdr', -12, { float: true }]])
	})

	it('Undo with nothing stored gets the value first', async () => {
		h.fake.setDesk('/ch/1/fdr', -10)
		await h.run(OscActionId.AdjustOscValue, { path: '/ch/1/fdr', delta: 4 })
		h.fake.setDesk('/ch/1/fdr', 'unknown')
		h.fake.osc.read.mockImplementation(async (path) => {
			h.fake.setDesk(path, -6)
			return true
		})
		await h.run(OscActionId.UndoOscAdjust, { path: '/ch/1/fdr', ...instant })
		expect(h.fake.sent.at(-1)).toEqual({ path: '/ch/1/fdr', value: -10 })
	})

	it('never parses a text-only value into a number', async () => {
		h.fake.setDesk('/ch/1/name', '12')
		await h.run(OscActionId.AdjustOscValue, { path: '/ch/1/name', delta: 1 })
		await h.run(OscActionId.UndoOscAdjust, { path: '/ch/1/name', ...instant })
		await h.run(OscActionId.StoreOscValue, { path: '/ch/1/name' })
		await h.run(OscActionId.RestoreOscValue, { path: '/ch/1/name', ...instant })
		expect(h.fake.sent).toEqual([])
		expect(warned('/ch/1/name')).toBe(true)
	})

	it('Undo without a previous Adjust sends nothing', async () => {
		h.fake.setDesk('/ch/1/fdr', -10)
		await h.run(OscActionId.UndoOscAdjust, { path: '/ch/1/fdr', ...instant })
		expect(h.fake.sent).toEqual([])
	})

	it('Store OSC Value can be restored by Restore Level, and Store Level by Restore OSC Value', async () => {
		h.fake.setDesk('/ch/1/fdr', -7)
		await h.run(OscActionId.StoreOscValue, { path: '/ch/1/fdr' })
		h.fake.setDesk('/ch/1/fdr', 0)
		await h.run(CommonActions.RestoreFader, { sel: '/ch/1', ...instant })
		expect(h.fake.sent).toEqual([{ path: '/ch/1/fdr', value: -7 }])

		h.fake.setDesk('/ch/2/fdr', -20)
		await h.run(CommonActions.StoreFader, { sel: '/ch/2' })
		h.fake.setDesk('/ch/2/fdr', 0)
		await h.run(OscActionId.RestoreOscValue, { path: '/ch/2/fdr', ...instant })
		expect(h.fake.sent.at(-1)).toEqual({ path: '/ch/2/fdr', value: -20 })
	})

	it('Adjust OSC Value can be undone by Undo Level Adjust', async () => {
		h.fake.setDesk('/ch/1/fdr', -10)
		await h.run(OscActionId.AdjustOscValue, { path: '/ch/1/fdr', delta: 5 })
		await h.run(CommonActions.UndoDeltaFader, { sel: '/ch/1', ...instant })
		expect(h.fake.sent.at(-1)).toEqual({ path: '/ch/1/fdr', value: -10 })
	})

	it('Restore with nothing stored warns and sends nothing', async () => {
		await h.run(OscActionId.RestoreOscValue, { path: '/ch/1/fdr', ...instant })
		expect(h.fake.sent).toEqual([])
		expect(logs.warn).toHaveBeenCalledOnce()
	})

	it.each([
		OscActionId.SetOscValue,
		OscActionId.AdjustOscValue,
		OscActionId.UndoOscAdjust,
		OscActionId.StoreOscValue,
		OscActionId.RestoreOscValue,
	])('%s loads its path when placed', async (id) => {
		expect(h.actions[id]).toMatchObject({ optionsToMonitorForSubscribe: ['path'] })
		await h.subscribe(id, { path: ' /ch/1/fdr ' })
		await h.subscribe(id, { path: 'ch/1/fdr' })
		expect(h.fake.osc.read.mock.calls).toEqual([['/ch/1/fdr']])
		expect(logs.warn).not.toHaveBeenCalled()
	})
})
