import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { InstanceStatus } from '@companion-module/base'
import { startEmulator, type Emulator } from '../../emulator/src/index.ts'
import { startFakeHost, useIntegrationTimers, type FakeHost } from './fake-host.ts'

let emulator: Emulator
let host: FakeHost

beforeEach(async () => {
	useIntegrationTimers()
	emulator = await startEmulator()
	host = await startFakeHost({
		consolePort: emulator.port,
		nativePort: emulator.nativePort,
		config: { prefetchVariablesOnStartup: false },
	})
	await host.until(() => host.status.status === InstanceStatus.Ok)
})

afterEach(async () => {
	await host.stop()
	await emulator.stop()
	vi.useRealTimers()
})

it('a mute changed on the console while it was silent shows in a placed feedback after Liveness recovers', async () => {
	const muted = host.placeFeedback('mute', { sel: '/ch/1', mute: '1' })
	await host.until(() => muted.value === false)

	emulator.silence(true)
	await host.until(() => host.status.status === InstanceStatus.Disconnected, { timeout: 10_000 })
	emulator.edit('/ch/1/mute', '1')
	emulator.silence(false)
	await host.until(() => host.status.status === InstanceStatus.Ok, { timeout: 10_000 })

	await host.until(() => muted.value === true, { timeout: 10_000 })
})

it('a fader changed on the console while it was silent is the base of a placed Adjust Level after Liveness recovers', async () => {
	const adjust = host.placeAction('fader-delta', {
		sel: '/ch/2',
		delta: 1,
		fadeDuration: 0,
		fadeAlgorithm: 'linear',
		fadeType: 'ease-in-out',
	})
	await host.until(() => host.instance.stateHandler?.state?.get('/ch/2/fdr') !== undefined)

	emulator.silence(true)
	await host.until(() => host.status.status === InstanceStatus.Disconnected, { timeout: 10_000 })
	emulator.edit('/ch/2/fdr', '-10')
	emulator.silence(false)
	await host.until(() => host.status.status === InstanceStatus.Ok, { timeout: 10_000 })
	await host.until(() => host.instance.stateHandler?.state?.get('/ch/2/fdr')?.at(-1)?.value === -10)

	await adjust.press()
	await host.until(() => Math.abs(Number(emulator.get('/ch/2/fdr').value) + 9) < 0.05)
})

it('a mute changed on the console after it restarted shows in a placed feedback', async () => {
	const muted = host.placeFeedback('mute', { sel: '/ch/1', mute: '1' })
	await host.until(() => muted.value === false)

	emulator.restart(6_000)
	await host.until(() => host.status.status === InstanceStatus.Disconnected, { timeout: 10_000 })
	await host.until(() => host.status.status === InstanceStatus.Ok, { timeout: 10_000 })
	emulator.edit('/ch/1/mute', '1')

	await host.until(() => muted.value === true)
})

it('a close from the old socket after a config change leaves the new state and status alone', async () => {
	const oldSocket = host.socket
	await host.instance.configUpdated({ ...host.instance.config, subscriptionInterval: 8000 })
	await host.until(() => host.status.status === InstanceStatus.Ok)
	emulator.edit('/ch/1/mute', '1')
	const muted = host.placeFeedback('mute', { sel: '/ch/1', mute: '1' })
	await host.until(() => muted.value === true)

	oldSocket.emit('close')
	await host.advance(1_000)
	expect(host.status.status).toBe(InstanceStatus.Ok)

	emulator.edit('/ch/1/mute', '0')
	await host.until(() => host.variables.ch1_mute === 0)
	await host.until(() => muted.value === false)
})

it('a config change does not report the old socket closing', async () => {
	const before = host.statusHistory.length
	await host.instance.configUpdated({ ...host.instance.config, subscriptionInterval: 8000 })
	await host.until(() => host.status.status === InstanceStatus.Ok)
	await host.advance(1_000)

	expect(host.statusHistory.slice(before)).not.toContainEqual(
		expect.objectContaining({ status: InstanceStatus.Disconnected }),
	)
})
