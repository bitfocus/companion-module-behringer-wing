import { describe, expect, it } from 'vitest'
import {
	Aux,
	Bus,
	Cards,
	Channel,
	Configuration,
	Control,
	Dca,
	Io,
	Main,
	Matrix,
	MuteGroup,
	Status,
	UsbPlayer,
} from '../index.js'
import { floatToOsc, generateDropdownChoices, intToOsc, stringToOsc } from '../utils.js'

describe('strip paths', () => {
	it.each([
		[Channel.Mute(1), '/ch/1/mute'],
		[Channel.Fader(40), '/ch/40/fdr'],
		[Channel.Pan(3), '/ch/3/pan'],
		[Channel.Solo(5), '/ch/5/$solo'],
		[Channel.Name(7), '/ch/7/name'],
		[Channel.RealName(7), '/ch/7/$name'],
		[Channel.InputGain(2), '/ch/2/in/set/$g'],
		[Channel.InputPhantomPower(2), '/ch/2/in/set/$vph'],
		[Channel.DelayAmount(4), '/ch/4/in/set/dly'],
		[Channel.MainInputConnectionGroup(9), '/ch/9/in/conn/grp'],
		[Channel.AltInputConnectionIndex(9), '/ch/9/in/conn/altin'],
		[Channel.LowCutFrequency(10), '/ch/10/flt/lcf'],
		[Channel.EqModel(11), '/ch/11/eq/mdl'],
		[Channel.EqBand(11, '4', 'q'), '/ch/11/eq/4q'],
		[Channel.DynamicsOn(12), '/ch/12/dyn/on'],
		[Aux.Mute(8), '/aux/8/mute'],
		[Aux.RealName(1), '/aux/1/$name'],
		[Aux.InputGain(3), '/aux/3/in/set/$g'],
		[Bus.Fader(16), '/bus/16/fdr'],
		[Bus.Mode(2), '/bus/2/busmode'],
		[Bus.DelayAmount(2), '/bus/2/dly/dly'],
		[Main.Mute(4), '/main/4/mute'],
		[Main.MonoSwitch(1), '/main/1/busmono'],
		[Matrix.Solo(8), '/mtx/8/$solo'],
		[Matrix.DirectInputIn(2), '/mtx/2/dir/in'],
		[Dca.Fader(16), '/dca/16/fdr'],
		[Dca.Name(1), '/dca/1/name'],
		[MuteGroup.Mute(8), '/mgrp/8/mute'],
	])('%s', (actual, expected) => {
		expect(actual).toBe(expected)
	})
})

describe('send paths', () => {
	it.each([
		['channel to bus', Channel.SendLevel(1, 16), '/ch/1/send/16/lvl'],
		['channel to bus mode', Channel.SendMode(3, 2), '/ch/3/send/2/mode'],
		['channel to main', Channel.MainSendOn(40, 4), '/ch/40/main/4/on'],
		['channel to matrix', Channel.MatrixSendLevel(2, 8), '/ch/2/send/MX8/lvl'],
		['aux to bus', Aux.SendPan(1, 3), '/aux/1/send/3/pan'],
		['aux to main', Aux.MainSendLevel(8, 1), '/aux/8/main/1/lvl'],
		['aux to matrix', Aux.MatrixSendOn(4, 5), '/aux/4/send/MX5/on'],
		['bus to bus', Bus.SendOn(1, 2), '/bus/1/send/2/on'],
		['bus to main', Bus.MainSendLevel(16, 4), '/bus/16/main/4/lvl'],
		['bus to matrix', Bus.MatrixSendPan(3, 1), '/bus/3/send/MX1/pan'],
		['main to matrix', Main.MatrixSendLevel(1, 8), '/main/1/send/MX8/lvl'],
	])('%s', (_kind, actual, expected) => {
		expect(actual).toBe(expected)
	})
})

describe('console paths', () => {
	it.each([
		[Control.SetSof(), '/$ctl/$stat/sof'],
		[Control.SetSelect(), '/$ctl/$stat/selidx'],
		[Control.LibraryAction(), '/$ctl/lib/$action'],
		[Control.GpioState(2), '/$ctl/gpio/2/gpstate'],
		[Control.LampLightIntensity(), '/$ctl/cfg/lights/lamp'],
		[Control.SaveNow(), '/$ctl/cfg/$savenow'],
		[Configuration.TalkbackOn('A'), '/cfg/talk/A/$on'],
		[Configuration.TalkbackBusAssign('B', 3), '/cfg/talk/B/B3'],
		[Configuration.TalkbackMatrixAssign('A', 2), '/cfg/talk/A/MX2'],
		[Configuration.TalkbackMainAssign('A', 1), '/cfg/talk/A/M1'],
		[Configuration.MonitorEqGain(1, 6), '/cfg/mon/1/eq/6g'],
		[Configuration.SoloDim(), '/cfg/solo/$dim'],
		[Configuration.ClockRate(), '/cfg/clkrate'],
		[UsbPlayer.PlayerAction(), '/play/$action'],
		[UsbPlayer.RecorderActiveState(), '/rec/$actstate'],
		[Cards.WLiveCardControl(2), '/cards/wlive/2/$ctl/control'],
		[Cards.WLiveAutoIn(), '/cards/wlive/autoin'],
		[Status.AesStatus('A'), '/$stat/A/stat'],
		[Status.USBState(), '/$stat/usbstate'],
		[Io.MainAltSwitch(), '/io/altsw'],
	])('%s', (actual, expected) => {
		expect(actual).toBe(expected)
	})
})

describe('command utilities', () => {
	it('wraps values in typed OSC arguments', () => {
		expect(intToOsc(3)).toEqual({ type: 'i', value: 3 })
		expect(floatToOsc(0.5)).toEqual({ type: 'f', value: 0.5 })
		expect(stringToOsc('x')).toEqual({ type: 's', value: 'x' })
	})

	it('builds dropdown choices with lower-case ids and the original label', () => {
		expect(generateDropdownChoices(['INT', 48000])).toEqual([
			{ id: 'int', label: 'INT' },
			{ id: '48000', label: '48000' },
		])
	})

	it.each([
		['clock rates', Configuration.getClockRateOptions(), Configuration.CLOCK_RATES.length],
		['clock sources', Configuration.getClockSourceOptions(), Configuration.CLOCK_SOURCES.length],
		['main links', Configuration.getMainLinkOptions(), Configuration.MAIN_LINKS.length],
		['usb configs', Configuration.getUsbConfigOptions(), Configuration.USB_CONFIGS.length],
		['StageConnect configs', Configuration.getScConfigOptions(), Configuration.SC_CONFIGS.length],
		['monitors', Configuration.getMonitorConfigOptions(), Configuration.MONITOR_NODES.length],
	])('offers every %s value once', (_name, choices, count) => {
		expect(new Set(choices.map((c) => c.id)).size).toBe(count)
	})

	it('lists every monitor source the desk offers', () => {
		expect(Configuration.MONITOR_SOURCE_OPTIONS).toHaveLength(1 + 4 + 8 + 16 + 8)
		expect(Configuration.MONITOR_SOURCE_OPTIONS).toContain('AUX.8')
	})
})
