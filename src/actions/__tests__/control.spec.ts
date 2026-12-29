import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { captureLogs } from '../../__tests__/log-capture.js'
import { OtherActionId as ControlActionId } from '../control.js'
import { ConfigActions } from '../config.js'
import { WingModel } from '../../models/types.js'
import { SETTLE_TIME } from '../../handlers/transitions.js'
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

	describe('Adjust Monitor Level', () => {
		const LEVEL = '/cfg/mon/2/$lvl'
		let rack: ActionHarness

		beforeEach(() => {
			vi.useFakeTimers()
			rack = setupActions(WingModel.Rack)
		})

		afterEach(() => {
			rack.fake.desk.transitions.stopAll()
			vi.useRealTimers()
		})

		const adjust = async (delta: number, options = {}) =>
			rack.run(ConfigActions.AdjustMonitorLevel, { mon: '2', delta, ...instant, ...options })
		const values = () => rack.fake.sent.map((s) => s.value as number)

		it.each([WingModel.Full, WingModel.Compact])('is not offered on the %s', (model) => {
			expect(setupActions(model).actions[ConfigActions.AdjustMonitorLevel]).toBeUndefined()
		})

		it.each([
			['up', -20, 3, -17],
			['down', -20, -3, -23],
			['up to the top of the range', 8, 5, 10],
			['down to -oo', -88, -5, -144],
			['up from -oo, starting at the fader floor', -144, 6, -84],
			['not at all below -oo', -144, -6, -144],
		])('moves the speakers %s', async (_case, start, delta, target) => {
			rack.fake.setDesk(LEVEL, start)
			await adjust(delta)
			expect(rack.fake.sent).toEqual([{ path: '/cfg/mon/2/lvl', value: target }])
			expect(rack.fake.osc.read).not.toHaveBeenCalled()
		})

		it('reads -oo as the console writes it', async () => {
			rack.fake.setDesk(LEVEL, '-oo')
			await adjust(6)
			expect(values()).toEqual([-84])
		})

		it.each(['1', '3', 'Phones'])('warns and sends nothing for monitor %j', async (mon) => {
			rack.fake.setDesk('/cfg/mon/1/$lvl', -20)
			rack.fake.setDesk(LEVEL, -20)
			await adjust(3, { mon })
			expect(rack.fake.sent).toEqual([])
			expect(logs.warn).toHaveBeenCalledTimes(1)
		})

		it('asks the console for a level it does not know yet', async () => {
			rack.fake.osc.read.mockImplementation(async (path) => {
				rack.fake.setDesk(path, -30)
				return true
			})
			await adjust(3)
			expect(rack.fake.osc.read).toHaveBeenCalledWith(LEVEL)
			expect(values()).toEqual([-27])
		})

		it('warns and sends nothing when the console does not report the level', async () => {
			rack.fake.osc.read.mockResolvedValue(false)
			await adjust(3)
			expect(rack.fake.sent).toEqual([])
			expect(logs.warn).toHaveBeenCalledWith(expect.stringContaining(LEVEL))
		})

		it('adds up quick turns before the console reports the first one', async () => {
			rack.fake.setDesk(LEVEL, -20)
			await adjust(1)
			await adjust(1)
			// The report of the first turn arrives late
			rack.fake.setDesk(LEVEL, -19)
			await adjust(1)
			expect(values()).toEqual([-19, -18, -17])
		})

		it('adds up quick turns made while the first one waits for the level', async () => {
			let answer = () => {}
			rack.fake.osc.read.mockImplementation(
				async () =>
					new Promise((resolve) => {
						const earlier = answer
						answer = () => {
							earlier()
							resolve(true)
						}
					}),
			)
			const turns = [adjust(1), adjust(1), adjust(1)]
			rack.fake.setDesk(LEVEL, -20)
			answer()
			await Promise.all(turns)
			expect(values()).toEqual([-19, -18, -17])
		})

		it('starts from the console again once its own move has settled', async () => {
			rack.fake.setDesk(LEVEL, -20)
			await adjust(1)
			await vi.advanceTimersByTimeAsync(SETTLE_TIME)
			rack.fake.setDesk(LEVEL, -40)
			await adjust(1)
			expect(values()).toEqual([-19, -39])
		})

		it('does not keep counting when the console ignores the set', async () => {
			rack.fake.setDesk(LEVEL, -20)
			await adjust(1)
			await vi.advanceTimersByTimeAsync(SETTLE_TIME)
			await adjust(1)
			expect(values()).toEqual([-19, -19])
		})

		it('adds to the end of a running fade and moves on from where the fade is', async () => {
			rack.fake.setDesk(LEVEL, -20)
			await rack.run(ConfigActions.SetMonitorLevel, { mon: '2', level: 0, ...instant, fadeDuration: 1000 })
			await vi.advanceTimersByTimeAsync(500)
			const middle = values().at(-1)!
			expect(middle).toBeGreaterThan(-20)
			expect(middle).toBeLessThan(0)
			// The console reports the fade behind time
			rack.fake.setDesk(LEVEL, -18)

			await adjust(-2, { fadeDuration: 1000 })
			const before = values().length
			await vi.advanceTimersByTimeAsync(50)
			expect(values()[before]).toBeCloseTo(middle, 0)
			await vi.advanceTimersByTimeAsync(2000)
			expect(values().at(-1)).toBeCloseTo(-2)
		})

		it('replaces a running fade when it has no fade itself', async () => {
			rack.fake.setDesk(LEVEL, -20)
			await rack.run(ConfigActions.SetMonitorLevel, { mon: '2', level: 0, ...instant, fadeDuration: 1000 })
			await vi.advanceTimersByTimeAsync(500)
			await adjust(-2)
			const count = values().length
			await vi.advanceTimersByTimeAsync(2000)
			expect(values()).toHaveLength(count)
			expect(values().at(-1)).toBe(-2)
		})

		it('Set Monitor Level fades from the level the console reports', async () => {
			rack.fake.setDesk(LEVEL, -10)
			await rack.run(ConfigActions.SetMonitorLevel, { mon: '2', level: -30, ...instant })
			await vi.advanceTimersByTimeAsync(SETTLE_TIME)
			rack.fake.setDesk(LEVEL, 0)
			await rack.run(ConfigActions.SetMonitorLevel, { mon: '2', level: -5, ...instant, fadeDuration: 1000 })
			await vi.advanceTimersByTimeAsync(50)
			expect(values()[1]).toBeCloseTo(-0.25)
		})

		it.each([ConfigActions.SetMonitorLevel, ConfigActions.AdjustMonitorLevel])(
			'%s loads the level when placed, only for the speakers',
			async (action) => {
				await rack.subscribe(action, { mon: '1' })
				expect(rack.fake.osc.read).not.toHaveBeenCalled()
				await rack.subscribe(action, { mon: '2' })
				expect(rack.fake.osc.read).toHaveBeenCalledWith(LEVEL)
				expect(logs.warn).not.toHaveBeenCalled()
			},
		)
	})
})
