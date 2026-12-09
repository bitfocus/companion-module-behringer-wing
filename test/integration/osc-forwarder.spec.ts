import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import dgram from 'node:dgram'
import { InstanceStatus } from '@companion-module/base'
import { startEmulator, type Emulator } from '../../emulator/src/index.ts'
import { startFakeHost, useIntegrationTimers, type FakeHost } from './fake-host.ts'
import type { Protocol } from '../../src/config.ts'

let emulator: Emulator
let host: FakeHost | undefined
let target: dgram.Socket
let forwarded: string[]

beforeEach(async () => {
	useIntegrationTimers()
	emulator = await startEmulator()
	forwarded = []
	target = dgram.createSocket('udp4')
	target.on('message', (packet) => forwarded.push(packet.toString('latin1')))
	await new Promise<void>((resolve) => target.bind(0, '127.0.0.1', resolve))
})

afterEach(async () => {
	await host?.stop()
	host = undefined
	await emulator.stop()
	target.close()
	vi.useRealTimers()
})

async function connect(protocol: Protocol): Promise<FakeHost> {
	host = await startFakeHost({
		consolePort: emulator.port,
		nativePort: emulator.nativePort,
		config: {
			protocol,
			meterPort: emulator.nativePort,
			enableOscForwarding: true,
			oscForwardingHost: '127.0.0.1',
			oscForwardingPort: target.address().port,
		},
	})
	await host.until(() => host!.status.status === InstanceStatus.Ok)
	return host
}

it('forwards a console change in OSC mode', async () => {
	const host = await connect('osc')
	const muted = host.placeFeedback('mute', { sel: '/ch/1', mute: '1' })
	await host.until(() => muted.value === false)
	await host.until(() => emulator.log.some((entry) => entry.peer === 'module'))

	emulator.edit('/ch/1/mute', '1')

	await host.until(() => forwarded.some((packet) => packet.startsWith('/ch/1/mute')))
})

it('forwards nothing in native mode, even with forwarding enabled', async () => {
	const host = await connect('native')
	const muted = host.placeFeedback('mute', { sel: '/ch/1', mute: '1' })
	await host.until(() => muted.value === false)

	emulator.edit('/ch/1/mute', '1')

	await host.until(() => muted.value === true)
	expect(forwarded).toEqual([])
})
