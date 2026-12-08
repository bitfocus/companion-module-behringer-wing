import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { InstanceStatus } from '@companion-module/base'
import { startEmulator, type Emulator, type LogEntry } from '../../emulator/src/index.ts'
import { startFakeHost, useIntegrationTimers, type FakeHost } from './fake-host.ts'

let emulator: Emulator
let host: FakeHost
let log: LogEntry[]

beforeEach(async () => {
	useIntegrationTimers()
	emulator = await startEmulator({
		state: { '/ch/12/mute': 1, '/ch/12/main/2/on': 1, '/ch/12/send/4/lvl': 0 },
	})
	log = []
	emulator.onLog((entry) => log.push(entry))
	host = await startFakeHost({
		consolePort: emulator.port,
		config: { protocol: 'native', meterPort: emulator.nativePort, prefetchVariablesOnStartup: false },
	})
	await host.until(() => host.status.status === InstanceStatus.Ok)
	await host.advance(1_000)
})

afterEach(async () => {
	await host.stop()
	await emulator.stop()
	vi.useRealTimers()
})

const reads = (): string[] =>
	log
		.filter((entry) => entry.address === 'native:read')
		.map((entry) => entry.args[0].value as string)
		.filter((path) => path !== '/$ctl/$stat/selidx')

it('a feedback placed after connect shows the console state at once, with no request', async () => {
	const readsBefore = reads()

	const muted = host.placeFeedback('mute', { sel: '/ch/12', mute: '1' })
	const assigned = host.placeFeedback('main-assign', { sel: '/ch/12', main: '/main/2' })
	const atUnity = host.placeFeedback('send-level', { src: '/ch/12', dest: '/bus/4', comparison: 'unity' })
	await host.advance(0)

	expect([muted.value, assigned.value, atUnity.value]).toEqual([true, true, true])
	expect(reads()).toEqual(readsBefore)
})

it('a send level feedback follows a change at the console', async () => {
	const atUnity = host.placeFeedback('send-level', { src: '/ch/2', dest: '/bus/3', comparison: 'unity' })
	await host.until(() => atUnity.value === true)

	emulator.edit('/ch/2/send/3/lvl', '-10')

	await host.until(() => atUnity.value === false)
})

it('a main assign feedback follows a change at the console', async () => {
	const assigned = host.placeFeedback('main-assign', { sel: '/ch/2', main: '/main/3' })
	await host.until(() => assigned.value === false)

	emulator.edit('/ch/2/main/3/on', '1')

	await host.until(() => assigned.value === true)
})

it('a level feedback follows a change at the console', async () => {
	const atUnity = host.placeFeedback('fader-level', { sel: '/aux/3', comparison: 'unity' })
	await host.until(() => atUnity.value === true)

	emulator.edit('/aux/3/fdr', '-10')

	await host.until(() => atUnity.value === false)
})

it('the Mute feedback with DCA and mute group mutes lights when a DCA or mute group mutes the strip', async () => {
	const muted = host.placeFeedback('mute', { sel: '/ch/40', mute: '1', include_dca_mgrp: true })
	await host.until(() => muted.value === false)

	emulator.edit('/ch/40/$mute', '2')

	await host.until(() => muted.value === true)
})

it('a mute feedback follows a change at the console', async () => {
	const muted = host.placeFeedback('mute', { sel: '/bus/9', mute: '1' })
	await host.until(() => muted.value === false)

	emulator.edit('/bus/9/mute', '1')

	await host.until(() => muted.value === true)
})
