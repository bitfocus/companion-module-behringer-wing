import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { InstanceStatus } from '@companion-module/base'
import { startEmulator, type Emulator, type LogEntry } from '../../emulator/src/index.ts'
import { startFakeHost, useIntegrationTimers, type FakeHost, type PlacedAction } from './fake-host.ts'
import type { NativePort } from '../../src/native/native-port.ts'

const OTHER_STRIPS = [
	{ kind: 'aux', last: 8 },
	{ kind: 'bus', last: 16 },
	{ kind: 'main', last: 4 },
	{ kind: 'mtx', last: 8 },
	{ kind: 'dca', last: 16 },
]
const otherStripsAtStart = Object.fromEntries(
	OTHER_STRIPS.flatMap(({ kind, last }) => [
		[`/${kind}/${last}/mute`, 1],
		[`/${kind}/${last}/fdr`, -20],
	]),
)

let emulator: Emulator
let host: FakeHost
let log: LogEntry[]

beforeEach(async () => {
	useIntegrationTimers()
	emulator = await startEmulator({ state: { '/ch/1/fdr': -12, '/ch/40/mute': 1, ...otherStripsAtStart } })
	log = []
	emulator.onLog((entry) => log.push(entry))
	host = await startFakeHost({
		consolePort: emulator.port,
		config: { protocol: 'native', meterPort: emulator.nativePort, prefetchVariablesOnStartup: false },
	})
	await host.until(() => host.status.status === InstanceStatus.Ok)
})

afterEach(async () => {
	await host.stop()
	await emulator.stop()
	vi.useRealTimers()
})

const port = (): NativePort => host.instance.session?.port as NativePort

const nativeReads = (): string[] =>
	log.filter((entry) => entry.address === 'native:read').map((entry) => entry.args[0].value as string)

const oscTraffic = (): LogEntry[] =>
	log.filter((entry) => !entry.address.startsWith('native:') && !entry.address.startsWith('meters:'))

it('reads the firmware and serial, then fills the Console Mirror with one root read and no other reads at startup', async () => {
	await host.until(() => host.variables.ch40_mute === 1 && host.variables.ch1_effective_level !== undefined)
	expect(host.variables.ch1_level).toBe(-12)
	expect(host.variables.ch1_effective_level).toBe(-12)
	expect(host.variables.ch2_mute).toBe(0)
	for (const { kind, last } of OTHER_STRIPS) {
		await host.until(() => host.variables[`${kind}${last}_mute`] === 1)
		expect(host.variables[`${kind}${last}_level`]).toBe(-20)
		expect(host.variables[`${kind}1_mute`]).toBe(0)
	}
	const mirror = port().mirror!
	expect(mirror.size).toBe(port().map!.leaves)
	expect(mirror.get('/ch/1/fdr')).toEqual({ type: 'f', value: -12 })
	expect(mirror.get('/ch/40/mute')).toEqual({ type: 'i', value: 1 })
	expect(nativeReads().filter((path) => path !== '/$ctl/$stat/selidx')).toEqual([
		'/$syscfg/$firmware',
		'/$syscfg/$serial',
		'/',
	])
})

it('a change at the console shows in the Console Mirror', async () => {
	emulator.edit('/ch/7/eq/on', '1')

	await host.until(() => port().mirror?.get('/ch/7/eq/on')?.value === 1)
})

it('an effective level variable follows a fader change at the console', async () => {
	await host.until(() => host.variables.bus3_effective_level !== undefined)

	emulator.edit('/bus/3/fdr', '-7')

	await host.until(() => host.variables.bus3_effective_level === -7)
})

it('the Mute feedback with DCA and mute group mutes lights from a $mute event', async () => {
	const effective = host.placeFeedback('mute', { sel: '/ch/39', mute: '1', include_dca_mgrp: true })
	await host.until(() => effective.value === false && host.variables.ch39_mute === 0)

	emulator.edit('/ch/39/$mute', '1')

	await host.until(() => effective.value === true)
	expect(host.variables.ch39_mute).toBe(0)
})

it('Set Level reads the fader back once, and the effective level follows', async () => {
	await host.placeAction('set-fader', { sel: '/ch/4', level: -9 }).press()

	await host.until(() => host.variables.ch4_effective_level === -9 && host.variables.ch4_level === -9)
	expect(port().mirror?.get('/ch/4/fdr')).toEqual({ type: 'f', value: -9 })
	expect(nativeReads().filter((path) => path.startsWith('/ch/4'))).toEqual(['/ch/4/fdr'])
})

describe.each(OTHER_STRIPS)('on $kind strips', ({ kind, last }) => {
	it('Set Mute with Toggle flips the mute at the console', async () => {
		await host.until(() => host.variables[`${kind}${last}_mute`] === 1)
		const toggle = host.placeAction('set-mute', { sel: `/${kind}/${last}`, mute: '-1' })

		await toggle.press()
		await host.until(
			() => emulator.get(`/${kind}/${last}/mute`).value === 0 && host.variables[`${kind}${last}_mute`] === 0,
		)
		await toggle.press()
		await host.until(
			() => emulator.get(`/${kind}/${last}/mute`).value === 1 && host.variables[`${kind}${last}_mute`] === 1,
		)
	})

	it('Set Level reaches the console and the module follows from its read', async () => {
		await host.placeAction('set-fader', { sel: `/${kind}/2`, level: -6 }).press()

		await host.until(() => emulator.get(`/${kind}/2/fdr`).value === -6 && host.variables[`${kind}2_level`] === -6)
	})

	it('a change at the console turns the placed feedbacks on', async () => {
		const muted = host.placeFeedback('mute', { sel: `/${kind}/1`, mute: '1' })
		const belowMinus30 = host.placeFeedback('fader-level', { sel: `/${kind}/1`, comparison: 'lt', level: -30 })
		await host.until(() => muted.value === false && belowMinus30.value === false)

		emulator.edit(`/${kind}/1/mute`, '1')
		emulator.edit(`/${kind}/1/fdr`, '-40')

		await host.until(() => muted.value === true && belowMinus30.value === true)
		expect(host.variables[`${kind}1_mute`]).toBe(1)
	})
})

it('Set Mute and Set Level reach the console and the module follows from its read', async () => {
	const muted = host.placeFeedback('mute', { sel: '/ch/3', mute: '1' })
	await host.until(() => muted.value === false)

	await host.placeAction('set-mute', { sel: '/ch/3', mute: '1' }).press()
	await host.placeAction('set-fader', { sel: '/ch/3', level: -6 }).press()

	await host.until(() => emulator.get('/ch/3/mute').value === 1 && emulator.get('/ch/3/fdr').value === -6)
	await host.until(() => muted.value === true && host.variables.ch3_level === -6)
})

it('Set Mute with Toggle flips the mute at the console', async () => {
	await host.until(() => host.variables.ch40_mute === 1)
	const toggle = host.placeAction('set-mute', { sel: '/ch/40', mute: '-1' })

	await toggle.press()
	await host.until(() => emulator.get('/ch/40/mute').value === 0 && host.variables.ch40_mute === 0)
	await toggle.press()
	await host.until(() => emulator.get('/ch/40/mute').value === 1 && host.variables.ch40_mute === 1)
})

it('a change at the console turns the placed feedbacks on', async () => {
	const muted = host.placeFeedback('mute', { sel: '/ch/5', mute: '1' })
	const belowMinus30 = host.placeFeedback('fader-level', { sel: '/ch/5', comparison: 'lt', level: -30 })
	await host.until(() => muted.value === false && belowMinus30.value === false)

	emulator.edit('/ch/5/mute', '1')
	emulator.edit('/ch/5/fdr', '-40')

	await host.until(() => muted.value === true && belowMinus30.value === true)
	expect(host.variables.ch5_mute).toBe(1)
})

it('sends nothing over OSC and keeps the connection open while idle', async () => {
	await host.placeAction('set-panorama', { sel: '/ch/1', pan: 50 }).press()
	await host.advance(30_000)

	expect(emulator.get('/ch/1/pan').value).toBe(50)
	expect(oscTraffic()).toEqual([])
	expect(emulator.status().holder).toBeUndefined()
	expect(emulator.status().nativeClients).toBe(1)
	expect(host.status.status).toBe(InstanceStatus.Ok)
	const problems = host.logs.filter((line) => line.level === 'warn' || line.level === 'error')
	expect(problems.filter((line) => !line.message.startsWith('The device detector'))).toEqual([])
	expect(host.logs.filter((line) => line.message.includes('Opening native connection'))).toHaveLength(1)
})

describe('actions over the Console Mirror', () => {
	const fade = (ms: number) => ({ fadeDuration: ms, fadeAlgorithm: 'linear', fadeType: 'ease-in-out' })
	const settled = async (action: PlacedAction): Promise<void> => {
		let done = false
		void action.press().then(() => (done = true))
		await host.until(() => done)
	}
	const entriesFor = (path: string): string[] =>
		log
			.filter((entry) => entry.args[0]?.value === path && entry.address !== 'native:select')
			.map((entry) => entry.address)

	it('Set Mute on and off sets the console and updates the Console Mirror without a read', async () => {
		await settled(host.placeAction('set-mute', { sel: '/ch/12', mute: '1' }))
		await host.until(() => emulator.get('/ch/12/mute').value === 1 && host.variables.ch12_mute === 1)
		await settled(host.placeAction('set-mute', { sel: '/ch/12', mute: '0' }))
		await host.until(() => emulator.get('/ch/12/mute').value === 0 && host.variables.ch12_mute === 0)

		expect(port().mirror?.get('/ch/12/mute')).toEqual({ type: 'i', value: 0 })
		expect(entriesFor('/ch/12/mute')).toEqual(['native:set', 'native:set'])
	})

	it('Set Mute with Toggle sends a click and takes the value from its echo', async () => {
		await settled(host.placeAction('set-mute', { sel: '/ch/12', mute: '-1' }))

		await host.until(() => port().mirror?.get('/ch/12/mute')?.value === 1 && host.variables.ch12_mute === 1)
		expect(emulator.get('/ch/12/mute').value).toBe(1)
	})

	it('a plain set of a stepped float reads the leaf back, so the mirror holds the value the console snapped to', async () => {
		await settled(host.placeAction('set-osc-value', { path: '/ch/12/eq/mix', value: 100.4, ...fade(0) }))

		await host.until(() => port().mirror?.get('/ch/12/eq/mix')?.value === 100)
		expect(entriesFor('/ch/12/eq/mix')).toEqual(['native:set', 'native:read'])
	})

	it('Set Level with a fade passes through the middle and ends at the target', async () => {
		emulator.edit('/ch/12/fdr', '-40')
		await host.until(() => port().mirror?.get('/ch/12/fdr')?.value === -40)

		await host.placeAction('set-fader', { sel: '/ch/12', level: 0, ...fade(1000) }).press()
		await host.advance(300)
		expect(emulator.get('/ch/12/fdr').value).toBeGreaterThan(-40)
		expect(emulator.get('/ch/12/fdr').value).toBeLessThan(0)

		await host.until(() => emulator.get('/ch/12/fdr').value === 0 && host.variables.ch12_level === 0)
	})

	it('Set Send Level reaches the console', async () => {
		await settled(host.placeAction('set-send-fader', { src: ['/ch/12'], dest: '/bus/3', level: -10, ...fade(0) }))

		await host.until(() => emulator.get('/ch/12/send/3/lvl').value === -10)
	})

	it('Set Send Tap reaches the console and the Send Tap feedback follows', async () => {
		const group = host.placeFeedback('send-tap', { src: '/ch/12', dest: '/bus/3', tap: 'GRP' })

		await settled(host.placeAction('set-send-tap', { src: '/ch/12', dest: '/bus/3', tap: 'GRP' }))

		await host.until(() => emulator.get('/ch/12/send/3/mode').value === 'GRP' && group.value === true)
	})

	it('Adjust Fader Level starts from the mirror with no read before the set', async () => {
		emulator.edit('/ch/12/fdr', '-10')
		await host.until(() => port().mirror?.get('/ch/12/fdr')?.value === -10)
		log.length = 0

		await settled(host.placeAction('fader-delta', { sel: '/ch/12', delta: 4, ...fade(0) }))

		await host.until(() => emulator.get('/ch/12/fdr').value === -6)
		expect(entriesFor('/ch/12/fdr')[0]).toBe('native:set')
	})

	it('a path the Node Map does not know is not sent and warns once', async () => {
		const send = host.placeAction('send-osc', { path: '/ch/12/nothing', type: 'float', value: '1' })
		await settled(send)
		await settled(send)

		const warnings = host.logs.filter((line) => line.level === 'warn' && line.message.includes('/ch/12/nothing'))
		expect(warnings).toHaveLength(1)
	})
})

it('reconnects after the console drops the connection and rebuilds the Console Mirror', async () => {
	await host.until(() => host.variables.ch40_mute === 1)
	const before = port().mirror
	emulator.restart(2_000)
	await host.until(() => host.status.status !== InstanceStatus.Ok)
	emulator.edit('/ch/40/mute', '0')

	await host.until(() => host.status.status === InstanceStatus.Ok, { timeout: 20_000 })
	await host.until(() => host.variables.ch40_mute === 0)
	expect(port().mirror).not.toBe(before)
	expect(port().mirror?.get('/ch/40/mute')).toEqual({ type: 'i', value: 0 })
	expect(nativeReads().filter((path) => path === '/')).toHaveLength(2)
})

it('reads every value again when Liveness recovers, so a change the console did not send reaches the mirror', async () => {
	await host.until(() => host.variables.ch40_mute === 1)
	emulator.silence(true)
	await host.until(() => host.status.status === InstanceStatus.Disconnected, { timeout: 10_000 })
	emulator.edit('/ch/40/mute', '0')
	emulator.silence(false)

	await host.until(() => host.status.status === InstanceStatus.Ok, { timeout: 10_000 })
	await host.until(() => host.variables.ch40_mute === 0)
	expect(port().mirror?.get('/ch/40/mute')).toEqual({ type: 'i', value: 0 })
})

describe('sets through the Native Port', () => {
	const send = (address: string, arg: { type: 'i'; value: number } | { type: 's'; value: string }): void =>
		port().send({ address, args: [arg] })

	it('sends a string enum index as its item and a pan int as a float', async () => {
		send('/ch/40/eq/leq', { type: 'i', value: 1 })
		send('/ch/40/pan', { type: 'i', value: 50 })

		await host.until(() => emulator.get('/ch/40/pan').value === 50 && port().mirror?.get('/ch/40/pan')?.value === 50)
		const leq = log.find((entry) => entry.address === 'native:set' && entry.args[0].value === '/ch/40/eq/leq')
		expect(leq?.args[1]).toEqual({ type: 's', value: 'SHV' })
		expect(leq?.problem).toBeUndefined()
		expect(port().mirror?.get('/ch/40/eq/leq')).toEqual({ type: 's', value: 'SHV' })
	})

	it("sets a send's pan while its pan link is off, though the walk found the pan read-only", async () => {
		expect(port().map?.definition('/ch/40/send/16/pan')?.readOnly).toBe(true)
		await host.until(() => port().mirror?.get('/ch/40/send/16/plink')?.value === 0)

		send('/ch/40/send/16/pan', { type: 'i', value: -100 })

		await host.until(() => emulator.get('/ch/40/send/16/pan').value === -100)
	})

	it("does not send a set on a send's pan while its pan link is on", async () => {
		emulator.edit('/ch/40/send/16/plink', '1')
		await host.until(() => port().mirror?.get('/ch/40/send/16/plink')?.value === 1)

		send('/ch/40/send/16/pan', { type: 'i', value: -100 })
		await host.advance(100)

		expect(log.filter((entry) => entry.address === 'native:set')).toEqual([])
		expect(host.logs.some((line) => line.level === 'warn' && line.message.includes('/ch/40/send/16/pan'))).toBe(true)
	})

	it('does not send a set on a read-only node and warns once for its path', async () => {
		send('/ch/40/$mute', { type: 'i', value: 1 })
		send('/ch/40/$mute', { type: 'i', value: 0 })
		await host.advance(100)

		expect(log.filter((entry) => entry.address === 'native:set')).toEqual([])
		expect(host.logs.filter((line) => line.level === 'warn' && line.message.includes('/ch/40/$mute'))).toHaveLength(1)
	})
})

describe('with meter variables on', () => {
	beforeEach(async () => {
		await host.stop()
		host = await startFakeHost({
			consolePort: emulator.port,
			config: {
				protocol: 'native',
				meterPort: emulator.nativePort,
				prefetchVariablesOnStartup: false,
				disableMeterVariables: false,
				meterGroups: ['meters-ch'],
			},
		})
		await host.until(() => host.status.status === InstanceStatus.Ok)
	})

	it('carries meters and engine values on one connection', async () => {
		emulator.setMeter('ch', 1, { outputLeft: -12 })
		emulator.edit('/ch/1/fdr', '-7')

		await host.until(() => host.variables.ch1_meter_out_l === -12 && host.variables.ch1_level === -7)
		expect(emulator.status().nativeClients).toBe(1)
		expect(emulator.status().meters).toHaveLength(1)
	})

	it('floors the meters while the connection is down and streams again with it', async () => {
		emulator.setMeter('ch', 1, { outputLeft: -12 })
		await host.until(() => host.variables.ch1_meter_out_l === -12)

		emulator.restart(2_000)
		await host.until(() => host.variables.ch1_meter_out_l === -90)
		await host.until(() => host.status.status === InstanceStatus.Ok, { timeout: 20_000 })

		await host.until(() => host.variables.ch1_meter_out_l === -12, { timeout: 10_000 })
		expect(emulator.status().nativeClients).toBe(1)
	})
})
