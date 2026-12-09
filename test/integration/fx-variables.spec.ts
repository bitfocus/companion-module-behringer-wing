import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { InstanceStatus } from '@companion-module/base'
import { startEmulator, type Emulator } from '../../emulator/src/index.ts'
import { startFakeHost, useIntegrationTimers, type FakeHost } from './fake-host.ts'

let emulator: Emulator
let host: FakeHost

beforeEach(async () => {
	useIntegrationTimers()
	emulator = await startEmulator()
	host = await startFakeHost({ consolePort: emulator.port })
	await host.until(() => host.status.status === InstanceStatus.Ok)
})

afterEach(async () => {
	await host.stop()
	await emulator.stop()
	vi.useRealTimers()
})

it('a delay time changed on the console sets the FX time and tempo variables', async () => {
	expect(host.variableDefinitions).toHaveProperty('fx2_bpm')

	// The startup prefetch can hold back the module's Subscription until after the first answers.
	await host.until(() => emulator.log.some((entry) => entry.peer === 'module'))
	emulator.edit('/fx/2/time', '500')

	await host.until(() => host.variables.fx2_bpm === 120)
	expect(host.variables.fx2_time).toBe(500)
})
