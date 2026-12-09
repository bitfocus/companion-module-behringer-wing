import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { randomUUID } from 'node:crypto'
import net from 'node:net'
import { InstanceStatus } from '@companion-module/base'
import { startEmulator, type Emulator, type LogEntry } from '../../emulator/src/index.ts'
import { startFakeHost, useIntegrationTimers, type FakeHost } from './fake-host.ts'
import type { NativePort } from '../../src/native/native-port.ts'
import { encodeNameRead, encodeNodeSet } from '../../src/native/protocol.ts'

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

/** Answers the module's firmware read itself with `answer`, and passes everything else on to the console. */
async function startFirmwareProxy(consolePort: number, answer: Buffer): Promise<net.Server> {
	const firmwareRead = encodeNameRead('/$syscfg/$firmware')
	const server = net.createServer((client) => {
		const upstream = net.connect(consolePort, '127.0.0.1')
		client.on('data', (chunk: Buffer) => {
			const at = chunk.indexOf(firmwareRead)
			if (at < 0) {
				upstream.write(chunk)
				return
			}
			client.write(answer)
			upstream.write(Buffer.concat([chunk.subarray(0, at), chunk.subarray(at + firmwareRead.length)]))
		})
		upstream.on('data', (chunk) => client.write(chunk))
		upstream.on('close', () => client.destroy())
		client.on('close', () => upstream.destroy())
		upstream.on('error', () => undefined)
		client.on('error', () => undefined)
	})
	await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
	return server
}

it('a name read answered only by a change event of another node keys no cache', async () => {
	await host.stop()
	const otherName = Buffer.concat([encodeNodeSet(0x1234, { type: 's', value: 'Vox' }), Buffer.from([0xde])])
	const proxy = await startFirmwareProxy(emulator.nativePort, otherName)
	log.length = 0
	host = await startFakeHost({
		consolePort: emulator.port,
		config: {
			protocol: 'native',
			meterPort: (proxy.address() as net.AddressInfo).port,
			prefetchVariablesOnStartup: false,
		},
	})
	await host.until(() => host.status.status === InstanceStatus.Ok)

	await reconnect()

	expect(walks()).toBe(2)
	proxy.close()
})
