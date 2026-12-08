import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { randomUUID } from 'node:crypto'
import { InstanceStatus } from '@companion-module/base'
import { startEmulator, type Emulator, type LogEntry } from '../../emulator/src/index.ts'
import { startFakeHost, useIntegrationTimers, type FakeHost } from './fake-host.ts'
import type { NativePort } from '../../src/native/native-port.ts'

let emulator: Emulator
let host: FakeHost
let log: LogEntry[]

beforeEach(async () => {
	useIntegrationTimers()
	// The cache outlives a test, so every test gets a console of its own.
	const serial = randomUUID().slice(0, 32)
	emulator = await startEmulator({
		state: { '/$syscfg/$firmware': '3.1.1', '/$syscfg/$serial': serial, '/ch/1/dyn/mdl': 'COMP' },
	})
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

const walks = (): number =>
	log.filter((entry) => entry.address === 'native:define' && entry.args[0].value === '/').length

const rootReads = (): number =>
	log.filter((entry) => entry.address === 'native:read' && entry.args[0].value === '/').length

async function reconnect(whileAway: () => void = () => undefined): Promise<void> {
	emulator.restart(2_000)
	await host.until(() => host.status.status !== InstanceStatus.Ok)
	whileAway()
	await host.until(() => host.status.status === InstanceStatus.Ok, { timeout: 20_000 })
}

it('a reconnect to the same console skips the walk and still reads every value', async () => {
	expect(walks()).toBe(1)
	const map = port().map

	await reconnect(() => emulator.edit('/ch/40/mute', '1'))

	expect(walks()).toBe(1)
	expect(rootReads()).toBe(2)
	expect(port().map).toBe(map)
	expect(port().mirror?.get('/ch/40/mute')).toEqual({ type: 'i', value: 1 })
	await host.until(() => host.variables.ch40_mute === 1)
})

it('a model change while away makes the module walk again', async () => {
	expect(port().map?.idOf('/ch/1/dyn/knee')).toBeDefined()

	await reconnect(() => emulator.edit('/ch/1/dyn/mdl', 'LA'))

	expect(walks()).toBe(2)
	expect(port().map?.idOf('/ch/1/dyn/knee')).toBeUndefined()
	expect(port().mirror?.size).toBe(port().map?.leaves)
})
