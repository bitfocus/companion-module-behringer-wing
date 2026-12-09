import { afterEach, beforeEach, it, vi } from 'vitest'
import { InstanceStatus } from '@companion-module/base'
import { startEmulator, type Emulator } from '../../emulator/src/index.ts'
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

it('switches the console between main and alt, and the Global Main/Alt feedback follows', async () => {
	const main = host.placeFeedback('main-alt-switch', { sel: '0' })
	const alt = host.placeFeedback('main-alt-switch', { sel: '1' })
	await host.until(() => main.value === true && alt.value === false)

	await host.placeAction('main-alt-switch', { sel: '1' }).press()
	await host.until(() => emulator.get('/io/altsw').value === 1)
	await host.until(() => main.value === false && alt.value === true)

	await host.placeAction('main-alt-switch', { sel: '-1' }).press()
	await host.until(() => emulator.get('/io/altsw').value === 0)
	await host.until(() => main.value === true && alt.value === false)
})
