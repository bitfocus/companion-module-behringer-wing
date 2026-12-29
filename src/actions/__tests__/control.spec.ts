import { beforeEach, describe, expect, it } from 'vitest'
import { captureLogs } from '../../__tests__/log-capture.js'
import { OtherActionId as ControlActionId } from '../control.js'
import { ConfigActions } from '../config.js'
import { WingModel } from '../../models/types.js'
import { instant, setupActions, type ActionHarness } from './helpers.js'

const logs = captureLogs()

describe('Control actions', () => {
	let h: ActionHarness

	beforeEach(() => {
		h = setupActions()
	})

	describe('Scenes', () => {
		it('recalls a scene by number', async () => {
			await h.run(ControlActionId.RecallSceneByNumber, { sceneId: 12 })
			expect(h.fake.sent).toEqual([
				{ path: '/$ctl/lib/$actionidx', value: 12 },
				{ path: '/$ctl/lib/$action', value: 'GO' },
			])
		})

		it('recalls a scene by its name', async () => {
			h.fake.state.sceneNameToIdMap.set('Verse', 7)
			await h.run(ControlActionId.RecallSceneByName, { sceneName: 'Verse' })
			expect(h.fake.sent).toEqual([
				{ path: '/$ctl/lib/$actionidx', value: 7 },
				{ path: '/$ctl/lib/$action', value: 'GO' },
			])
		})

		// An unknown name falls back to index 0, so GO fires the currently selected scene
		it.fails('does not fire GO for an unknown scene name', async () => {
			await h.run(ControlActionId.RecallSceneByName, { sceneName: 'Missing' })
			expect(h.fake.sent).toEqual([])
		})

		it('clears the selection index before a plain GO', async () => {
			await h.run(ControlActionId.SendLibraryAction, { act: 'GO' })
			await h.run(ControlActionId.SendLibraryAction, { act: 'NEXT' })
			expect(h.fake.sent).toEqual([
				{ path: '/$ctl/lib/$actionidx', value: 0 },
				{ path: '/$ctl/lib/$action', value: 'GO' },
				{ path: '/$ctl/lib/$action', value: 'NEXT' },
			])
		})
	})

	describe('Sends on Fader', () => {
		it.each([
			['/ch/1', 2],
			['/aux/1', 42],
			['/bus/1', 50],
			['/main/1', 66],
			['/mtx/1', 70],
			['off', 1],
			['current', 0],
		])('turns SOF on for %s', async (channel, value) => {
			await h.run(ControlActionId.SetSOF, { toggle: false, channel })
			expect(h.fake.sent).toEqual([{ path: '/$ctl/$stat/sof', value }])
		})

		it('turns SOF off when toggling the strip that is already active', async () => {
			h.fake.setDesk('/$ctl/$stat/sof', 1)
			await h.run(ControlActionId.SetSOF, { toggle: true, channel: '/ch/1' })
			expect(h.fake.sent).toEqual([{ path: '/$ctl/$stat/sof', value: 1 }])
		})

		it('moves SOF when toggling a different strip', async () => {
			h.fake.setDesk('/$ctl/$stat/sof', 1)
			await h.run(ControlActionId.SetSOF, { toggle: true, channel: '/ch/2' })
			expect(h.fake.sent).toEqual([{ path: '/$ctl/$stat/sof', value: 3 }])
		})
	})

	it('selects a strip by its index', async () => {
		await h.run(ControlActionId.SetSelected, { channel: '/bus/2' })
		expect(h.fake.sent).toEqual([{ path: '/$ctl/$stat/selidx', value: 50 }])
	})

	it('selects nothing for a selection that names no strip', async () => {
		await h.run(ControlActionId.SetSelected, { channel: '/ch/41' })
		await h.run(ControlActionId.SetSelected, { channel: 'Vocals' })
		expect(h.fake.sent).toEqual([])
	})

	it('sets GPIO mode and state', async () => {
		await h.run(ControlActionId.SetGpioMode, { gpio: '2', mode: 'TGLNO' })
		await h.run(ControlActionId.SetGpioState, { sel: '2', state: '-1' })
		expect(h.fake.sent).toEqual([
			{ path: '/$ctl/gpio/2/mode', value: 'TGLNO' },
			{ path: '/$ctl/gpio/2/gpstate', value: -1 },
		])
	})

	it('only changes the light intensities that were filled in', async () => {
		await h.run(ControlActionId.SetLightIntensities, { lamp: '80', meters: '25.5', btns: '', ...instant })
		expect(h.fake.sent).toEqual([
			{ path: '/$ctl/cfg/lights/meters', value: 25.5 },
			{ path: '/$ctl/cfg/lights/lamp', value: 80 },
		])
	})
})

describe('Configuration actions', () => {
	let h: ActionHarness

	beforeEach(() => {
		h = setupActions()
	})

	it('sets the solo bus switches', async () => {
		await h.run(ConfigActions.SetSoloMute, { mute: '-1' })
		await h.run(ConfigActions.SetSoloDim, { dim: '1' })
		await h.run(ConfigActions.SetSoloMono, { mono: '0' })
		await h.run(ConfigActions.SetSoloLRSwap, { swap: '1' })
		expect(h.fake.sent).toEqual([
			{ path: '/cfg/solo/mute', value: -1 },
			{ path: '/cfg/solo/$dim', value: 1 },
			{ path: '/cfg/solo/$mono', value: 0 },
			{ path: '/cfg/solo/$flip', value: 1 },
		])
	})

	it.each([
		['/bus/3', '/cfg/talk/A/B3'],
		['/mtx/2', '/cfg/talk/A/MX2'],
		['/main/1', '/cfg/talk/A/M1'],
	])('assigns talkback to %s', async (dest, path) => {
		await h.run(ConfigActions.TalkbackAssign, { tb: 'A', dest, assign: '1' })
		expect(h.fake.sent).toEqual([{ path, value: 1 }])
	})

	it.each(['/ch/1', '', '/bus'])('warns and sends nothing for talkback destination %j', async (dest) => {
		await h.run(ConfigActions.TalkbackAssign, { tb: 'A', dest, assign: '1' })
		expect(h.fake.sent).toEqual([])
		expect(logs.warn).toHaveBeenCalledTimes(1)
	})

	it('switches talkback on', async () => {
		await h.run(ConfigActions.TalkbackOn, { tb: 'B', solo: '1' })
		expect(h.fake.sent).toEqual([{ path: '/cfg/talk/B/$on', value: 1 }])
	})

	it('sets the monitor source level', async () => {
		await h.run(ConfigActions.SetMonitorSourceLevel, { mon: '2', level: -10, ...instant })
		expect(h.fake.sent).toEqual([{ path: '/cfg/mon/2/srclvl', value: -10 }])
	})

	describe('Set Monitor Level', () => {
		it.each([WingModel.Full, WingModel.Compact])(
			'is not offered on the %s, whose monitor knobs are analog',
			(model) => {
				expect(setupActions(model).actions[ConfigActions.SetMonitorLevel]).toBeUndefined()
			},
		)

		it('offers only the speakers on the Rack, whose phones level is a knob', () => {
			const definition = setupActions(WingModel.Rack).actions[ConfigActions.SetMonitorLevel]
			expect(definition && definition.options.find((o) => o.id === 'mon')).toMatchObject({
				choices: [{ id: '2', label: 'Monitor 2 (Speakers)' }],
				default: '2',
				// Without it Companion rejects a saved Monitor 1 before the action can say why
				allowInvalidValues: true,
			})
		})

		it.each(['2', 2])('sets the speaker level on the Rack for monitor %j', async (mon) => {
			const rack = setupActions(WingModel.Rack)
			await rack.run(ConfigActions.SetMonitorLevel, { mon, level: -20, ...instant })
			expect(rack.fake.sent).toEqual([{ path: '/cfg/mon/2/lvl', value: -20 }])
			expect(logs.warn).not.toHaveBeenCalled()
		})

		it.each([
			['1', 'a knob on the console sets the phones level'],
			[1, 'a knob on the console sets the phones level'],
			['3', 'no such monitor'],
			['', 'no such monitor'],
			['Phones', 'no such monitor'],
		])('warns and sends nothing for monitor %j from a saved button or expression', async (mon, reason) => {
			const rack = setupActions(WingModel.Rack)
			await rack.run(ConfigActions.SetMonitorLevel, { mon, level: -20, ...instant })
			await rack.run(ConfigActions.SetMonitorLevel, { mon, level: -20, ...instant, fadeDuration: 100 })
			expect(rack.fake.sent).toEqual([])
			expect(logs.warn).toHaveBeenCalledTimes(2)
			expect(logs.warn).toHaveBeenCalledWith(expect.stringContaining(reason))
		})
	})
})
