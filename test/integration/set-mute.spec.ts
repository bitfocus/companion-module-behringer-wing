import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { InstanceStatus } from '@companion-module/base'
import { startEmulator, type Emulator } from '../../emulator/src/index.ts'
import { startFakeHost, suiteProtocol, useIntegrationTimers, type FakeHost } from './fake-host.ts'

let emulator: Emulator
let host: FakeHost

beforeEach(async () => {
	useIntegrationTimers()
	emulator = await startEmulator()
	host = await startFakeHost({ consolePort: emulator.port, nativePort: emulator.nativePort })
	await host.until(() => host.status.status === InstanceStatus.Ok)
})

afterEach(async () => {
	await host.stop()
	await emulator.stop()
	vi.useRealTimers()
})

it('pressing Set Mute mutes the channel on the console, and the module follows from its Get', async () => {
	const muted = host.placeFeedback('mute', { sel: '/ch/1', mute: '1' })
	await host.until(() => host.variables.ch1_mute === 0)
	expect(muted.value).toBe(false)

	await host.placeAction('set-mute', { sel: '/ch/1', mute: '1' }).press()

	await host.until(() => emulator.get('/ch/1/mute').value === 1)
	await host.until(() => muted.value === true)
	await host.until(() => host.variables.ch1_mute === 1)
	if (suiteProtocol === 'native') return
	const setIndex = emulator.log.findIndex((entry) => entry.address === '/ch/1/mute' && entry.args.length === 1)
	const followUpGet = emulator.log
		.slice(setIndex + 1)
		.find((entry) => entry.direction === 'in' && entry.address === '/ch/1/mute' && entry.args.length === 0)
	expect(followUpGet).toBeDefined()
})
