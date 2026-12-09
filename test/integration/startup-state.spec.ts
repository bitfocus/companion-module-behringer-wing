import { afterEach, beforeEach, it, vi } from 'vitest'
import { InstanceStatus } from '@companion-module/base'
import { startEmulator, type Emulator } from '../../emulator/src/index.ts'
import { startFakeHost, suiteProtocol, useIntegrationTimers, type FakeHost } from './fake-host.ts'

let emulator: Emulator
let host: FakeHost

beforeEach(() => {
	useIntegrationTimers()
})

afterEach(async () => {
	await host.stop()
	await emulator.stop()
	vi.useRealTimers()
})

it('a fader level seeded in the Emulator shows in the module variable after the startup prefetch', async () => {
	emulator = await startEmulator({ state: { '/ch/1/fdr': -12.5, '/ch/2/fdr': '-oo' } })
	host = await startFakeHost({ consolePort: emulator.port, nativePort: emulator.nativePort })
	await host.until(() => host.status.status === InstanceStatus.Ok)

	await host.until(() => host.variables.ch1_level === -12.5)
	await host.until(() => host.variables.ch2_level === '-oo')
})

it('the desk IP and name show in the module variables after connecting', async () => {
	emulator = await startEmulator()
	host = await startFakeHost({ consolePort: emulator.port, nativePort: emulator.nativePort })

	await host.until(() => host.variables.desk_ip === '127.0.0.1')
	// The Emulator names itself WING-EMU only in its `/?` reply; its native `/$syscfg/consolename` is empty
	if (suiteProtocol === 'osc') await host.until(() => host.variables.desk_name === 'WING-EMU')
})
