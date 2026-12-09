import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { InstanceStatus } from '@companion-module/base'
import { startEmulator, type Emulator } from '../../emulator/src/index.ts'
import { EqModelChoice } from '../../src/choices/eq.ts'
import { startFakeHost, useIntegrationTimers, type FakeHost } from './fake-host.ts'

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

it('Set Channel EQ Model with Mach EQ4 picked from the dropdown sets the model on the console', async () => {
	const machEq4 = EqModelChoice.find((choice) => choice.label === 'Mach EQ4')
	expect(machEq4).toBeDefined()

	await host.placeAction('set-channel-eq-type', { channel: '/ch/1', model: machEq4!.id }).press()

	await host.until(() => emulator.get('/ch/1/eq/mdl').value === 'MACH4')
})
