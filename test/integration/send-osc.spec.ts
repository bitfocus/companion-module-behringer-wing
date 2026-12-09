import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { InstanceStatus } from '@companion-module/base'
import { startEmulator, type Emulator, type LogEntry } from '../../emulator/src/index.ts'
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

const find = (direction: LogEntry['direction'], address: string, argCount: number): LogEntry | undefined =>
	emulator.log.find((e) => e.direction === direction && e.address === address && e.args.length === argCount)

it('Send OSC sets a fader to a fractional dB value as a float, and a get reads it back', async () => {
	await host.placeAction('send-osc', { path: '/ch/1/fdr', type: 'float', value: '-3.5' }).press()

	await host.until(() => emulator.get('/ch/1/fdr').value === -3.5)
	if (suiteProtocol === 'native') {
		expect(find('in', 'native:set', 2)?.args).toEqual([
			{ type: 's', value: '/ch/1/fdr' },
			{ type: 'f', value: -3.5 },
		])
	} else {
		expect(find('in', '/ch/1/fdr', 1)?.args).toEqual([{ type: 'f', value: -3.5 }])
	}

	emulator.clearLog()
	await host.placeAction('send-osc', { path: '/ch/1/fdr', type: 'none' }).press()

	if (suiteProtocol === 'osc') {
		await host.until(() => find('out', '/ch/1/fdr', 3) !== undefined)
		expect(find('out', '/ch/1/fdr', 3)?.args.at(-1)).toEqual({ type: 'f', value: -3.5 })
	}
	await host.until(() => host.instance.stateHandler?.state?.get('/ch/1/fdr')?.at(-1)?.value === -3.5)
})

it('Send OSC with an unknown argument type warns and sends nothing', async () => {
	emulator.clearLog()
	await host.placeAction('send-osc', { path: '/ch/1/fdr', type: 'f', value: '-3.5' }).press()

	const warning = "Send OSC to /ch/1/fdr skipped: unknown argument type 'f'"
	await host.until(() => host.logs.some((line) => line.level === 'warn' && line.message === warning))
	expect(emulator.log.filter((e) => e.direction === 'in' && e.address === '/ch/1/fdr')).toEqual([])
})
