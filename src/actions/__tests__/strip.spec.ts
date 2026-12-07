import { beforeEach, describe, expect, it } from 'vitest'
import { captureLogs } from '../../__tests__/log-capture.js'
import { CommonActions } from '../common.js'
import { instant, setupActions, type ActionHarness } from './helpers.js'

const logs = captureLogs()

describe('Strip actions', () => {
	let h: ActionHarness

	beforeEach(() => {
		h = setupActions()
	})

	describe('Set Mute', () => {
		it.each([
			['/ch/1', '/ch/1/mute'],
			['/aux/8', '/aux/8/mute'],
			['/bus/16', '/bus/16/mute'],
			['/mtx/2', '/mtx/2/mute'],
			['/main/1', '/main/1/mute'],
			['/dca/3', '/dca/3/mute'],
			['/mgrp/4', '/mgrp/4/mute'],
		])('mutes %s', async (sel, path) => {
			await h.run(CommonActions.SetMute, { sel, mute: '1' })
			expect(h.fake.sent).toEqual([{ path, value: 1 }])
		})

		it('unmutes and toggles', async () => {
			await h.run(CommonActions.SetMute, { sel: '/ch/5', mute: '0' })
			await h.run(CommonActions.SetMute, { sel: '/ch/5', mute: '-1' })
			expect(h.fake.sent).toEqual([
				{ path: '/ch/5/mute', value: 0 },
				{ path: '/ch/5/mute', value: -1 },
			])
		})
	})

	describe('Solo', () => {
		it('sets and toggles solo', async () => {
			await h.run(CommonActions.SetSolo, { sel: '/bus/2', solo: '1' })
			await h.run(CommonActions.SetSolo, { sel: '/dca/1', solo: '-1' })
			expect(h.fake.sent).toEqual([
				{ path: '/bus/2/$solo', value: 1 },
				{ path: '/dca/1/$solo', value: -1 },
			])
		})

		it('clears solo on every channel, aux, bus, matrix and main', async () => {
			await h.run(CommonActions.ClearSolo)
			const paths = h.fake.sent.map((s) => s.path)
			expect(h.fake.sent.every((s) => s.value === 0)).toBe(true)
			expect(paths).toHaveLength(40 + 8 + 16 + 8 + 4)
			expect(paths).toContain('/ch/40/$solo')
			expect(paths).toContain('/aux/8/$solo')
			expect(paths).toContain('/main/4/$solo')
			expect(paths).toContain('/mtx/8/$solo')
		})
	})

	describe('Naming and appearance', () => {
		it('sets a channel name as a string', async () => {
			await h.run(CommonActions.SetName, { sel: '/ch/3', name: 'Kick In' })
			expect(h.fake.sent).toEqual([{ path: '/ch/3/name', value: 'Kick In' }])
		})

		it('sets a mute group name', async () => {
			await h.run(CommonActions.SetName, { sel: '/mgrp/2', name: 'Band' })
			expect(h.fake.sent).toEqual([{ path: '/mgrp/2/name', value: 'Band' }])
		})

		it('sets scribble light and color', async () => {
			await h.run(CommonActions.SetScribbleLight, { sel: '/dca/2', led: '0' })
			await h.run(CommonActions.SetScribbleLightColor, { sel: '/main/1', color: '5' })
			expect(h.fake.sent).toEqual([
				{ path: '/dca/2/led', value: 0 },
				{ path: '/main/1/col', value: 5 },
			])
		})
	})

	describe('Input', () => {
		it('skips a strip without the parameter and names it readably', async () => {
			await h.run(CommonActions.SetAutoSourceSwitch, { channel: '/bus/1', auto_source: 1 })
			expect(h.fake.sent).toEqual([])
			expect(logs.warn).toHaveBeenCalledWith('/bus/1 has no auto source switch, action skipped')
		})

		it('sets the main connection group and index', async () => {
			await h.run(CommonActions.SetMainConnection, { channel: '/ch/1', group: 'LCL', index: 3 })
			expect(h.fake.sent).toEqual([
				{ path: '/ch/1/in/conn/grp', value: 'LCL' },
				{ path: '/ch/1/in/conn/in', value: 3 },
			])
		})

		it('sets the gain of a channel', async () => {
			await h.run(CommonActions.SetGain, { sel: '/ch/2', gain: 12.5, ...instant })
			expect(h.fake.sent).toEqual([{ path: '/ch/2/in/set/$g', value: 12.5 }])
		})

		it('adjusts the gain from the desk value and undoes it', async () => {
			h.fake.setDesk('/ch/2/in/set/$g', 10)
			await h.run(CommonActions.DeltaGain, { sel: '/ch/2', gain: 3, ...instant })
			await h.run(CommonActions.UndoDeltaGain, { sel: '/ch/2', ...instant })
			expect(h.fake.sent.map((s) => s.value)).toEqual([13, 10])
		})

		it.each([
			CommonActions.SetGain,
			CommonActions.StoreGain,
			CommonActions.RestoreGain,
			CommonActions.DeltaGain,
			CommonActions.UndoDeltaGain,
		])('%s offers only channels and auxes', (actionId) => {
			const def = h.actions[actionId]
			if (!def) throw new Error(`No action '${actionId}'`)
			const sel = def.options.find((o) => o.id === 'sel') as { choices: { id: string }[] }
			const prefixes = new Set(sel.choices.map((c) => c.id.split('/')[1]))
			expect([...prefixes]).toEqual(['ch', 'aux'])
		})

		it('skips a saved bus selection without sending', async () => {
			h.fake.setDesk('/bus/1/in/set/$g', 0)
			await h.run(CommonActions.DeltaGain, { sel: '/bus/1', gain: 3, ...instant })
			expect(h.fake.sent).toEqual([])
		})
	})

	describe('Delay', () => {
		it('sends the mode then the amount for that mode', async () => {
			await h.run(CommonActions.SetDelayAmount, { sel: '/ch/1', mode: 'MS', amount_ms: 12.3, amount_m: 4 })
			expect(h.fake.sent).toEqual([
				{ path: '/ch/1/in/set/dlymode', value: 'MS' },
				{ path: '/ch/1/in/set/dly', value: 12.3 },
			])
		})

		it('uses the bus delay node', async () => {
			await h.run(CommonActions.SetDelay, { sel: '/bus/1', delay: '1' })
			expect(h.fake.sent).toEqual([{ path: '/bus/1/dly/on', value: 1 }])
		})
	})

	describe('Set Insert On', () => {
		it('switches both inserts of a bus', async () => {
			await h.run(CommonActions.SetInsertOn, { insert: 'pre-post', sel: '/bus/3', enable: '1' })
			expect(h.fake.sent).toEqual([
				{ path: '/bus/3/preins/on', value: 1 },
				{ path: '/bus/3/postins/on', value: 1 },
			])
		})

		it('only switches the pre insert of an aux, which has no post insert', async () => {
			await h.run(CommonActions.SetInsertOn, { insert: 'pre-post', sel: '/aux/1', enable: '0' })
			expect(h.fake.sent).toEqual([{ path: '/aux/1/preins/on', value: 0 }])
		})

		it('loads the post insert state when subscribing to it', async () => {
			await h.subscribe(CommonActions.SetInsertOn, { insert: 'post', sel: '/ch/1' })
			expect(h.fake.ensureLoaded).toHaveBeenCalledWith('/ch/1/postins/on')
		})
	})
})
