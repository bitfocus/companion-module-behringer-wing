import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { InstanceStatus } from '@companion-module/base'
import { startEmulator, type Emulator } from '../../emulator/src/index.ts'
import { startFakeHost, useIntegrationTimers, type FakeHost } from './fake-host.ts'

describe('connection', () => {
	let emulator: Emulator
	let host: FakeHost

	beforeEach(async () => {
		useIntegrationTimers()
		emulator = await startEmulator()
		host = await startFakeHost({ consolePort: emulator.port })
	})

	afterEach(async () => {
		await host.stop()
		await emulator.stop()
		vi.useRealTimers()
	})

	it('connects to the Emulator through the Console Port setting and reports OK', async () => {
		await host.until(() => host.status.status === InstanceStatus.Ok)

		// The startup prefetch can push the first probe out of the log, so wait for a later one.
		const probe = emulator.waitFor({ address: '/?', direction: 'in' }, { timeout: 5000, newOnly: true })
		await host.advance(2500)
		await expect(probe).resolves.toMatchObject({ address: '/?' })
	})
})
