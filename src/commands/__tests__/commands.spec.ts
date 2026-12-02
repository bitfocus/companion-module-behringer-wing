import { describe, expect, it } from 'vitest'
import { Cards, Configuration, Control, Status } from '../index.js'
import { floatToOsc, generateDropdownChoices, intToOsc, stringToOsc } from '../utils.js'

describe('console paths', () => {
	it.each([
		[Control.GpioState(2), '/$ctl/gpio/2/gpstate'],
		[Configuration.TalkbackOn('A'), '/cfg/talk/A/$on'],
		[Configuration.TalkbackBusAssign('B', 3), '/cfg/talk/B/B3'],
		[Configuration.TalkbackMatrixAssign('A', 2), '/cfg/talk/A/MX2'],
		[Configuration.TalkbackMainAssign('A', 1), '/cfg/talk/A/M1'],
		[Cards.WLiveCardControl(2), '/cards/wlive/2/$ctl/control'],
		[Status.AesStatus('A'), '/$stat/A/stat'],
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
