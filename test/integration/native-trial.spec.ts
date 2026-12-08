import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { InstanceStatus } from '@companion-module/base'
import { startEmulator, type Emulator, type LogEntry } from '../../emulator/src/index.ts'
import { startFakeHost, useIntegrationTimers, type FakeHost } from './fake-host.ts'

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
		config: { nativeTrial: true, meterPort: emulator.nativePort, prefetchVariablesOnStartup: false },
	})
	await host.until(() => host.status.status === InstanceStatus.Ok)
})

afterEach(async () => {
	await host.stop()
	await emulator.stop()
	vi.useRealTimers()
})

const oscTraffic = (): LogEntry[] =>
	log.filter((entry) => !entry.address.startsWith('native:') && !entry.address.startsWith('meters:'))

it('reads every strip mute and fader and their $ twins once at startup', async () => {
	await host.until(() => host.variables.ch40_mute === 1 && host.variables.ch1_effective_level !== undefined)
	expect(host.variables.ch1_level).toBe(-12)
	expect(host.variables.ch1_effective_level).toBe(-12)
	expect(host.variables.ch2_mute).toBe(0)
	for (const { kind, last } of OTHER_STRIPS) {
		await host.until(() => host.variables[`${kind}${last}_mute`] === 1)
		expect(host.variables[`${kind}${last}_level`]).toBe(-20)
		expect(host.variables[`${kind}1_mute`]).toBe(0)
	}
	const reads = log.filter((entry) => entry.address === 'native:read').map((entry) => entry.args[0].value)
	const nodeReads = reads.filter((path) => path !== '/$ctl/$stat/selidx')
	expect(nodeReads).toHaveLength(336)
	expect(new Set(nodeReads).size).toBe(336)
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

it('Set Level reads the $ twin back, so the effective level follows the module own set', async () => {
	await host.placeAction('set-fader', { sel: '/ch/4', level: -9 }).press()

	await host.until(() => host.variables.ch4_effective_level === -9)
	expect(
		log.filter((entry) => entry.address === 'native:read' && entry.args[0].value === '/ch/4/$fdr').length,
	).toBeGreaterThanOrEqual(2)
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
		const atUnity = host.placeFeedback('fader-level', { sel: `/${kind}/1`, comparison: 'unity' })
		await host.until(() => muted.value === false && atUnity.value === false)

		emulator.edit(`/${kind}/1/mute`, '1')
		emulator.edit(`/${kind}/1/fdr`, '0')

		await host.until(() => muted.value === true && atUnity.value === true)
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
	const atUnity = host.placeFeedback('fader-level', { sel: '/ch/5', comparison: 'unity' })
	await host.until(() => muted.value === false && atUnity.value === false)

	emulator.edit('/ch/5/mute', '1')
	emulator.edit('/ch/5/fdr', '0')

	await host.until(() => muted.value === true && atUnity.value === true)
	expect(host.variables.ch5_mute).toBe(1)
})

it('sends nothing over OSC, keeps the connection open while idle, and leaves other paths inert', async () => {
	const panAction = host.placeAction('set-panorama', { sel: '/ch/1', pan: 50 })
	await panAction.press()
	await host.advance(30_000)

	expect(oscTraffic()).toEqual([])
	expect(emulator.status().holder).toBeUndefined()
	expect(emulator.status().nativeClients).toBe(1)
	expect(host.status.status).toBe(InstanceStatus.Ok)
	const problems = host.logs.filter((line) => line.level === 'warn' || line.level === 'error')
	expect(problems.filter((line) => !line.message.startsWith('The device detector'))).toEqual([])
	expect(host.logs.filter((line) => line.message.includes('Native protocol trial is on'))).toHaveLength(1)
})

it('reconnects after the console drops the connection and reads the values again', async () => {
	await host.until(() => host.variables.ch40_mute === 1)
	emulator.restart(2_000)
	await host.until(() => host.status.status !== InstanceStatus.Ok)
	emulator.edit('/ch/40/mute', '0')

	await host.until(() => host.status.status === InstanceStatus.Ok, { timeout: 20_000 })
	await host.until(() => host.variables.ch40_mute === 0)
})
