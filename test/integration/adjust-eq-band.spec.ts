import { afterEach, beforeEach, expect, it, vi } from 'vitest'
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

const hf = '/mtx/1/eq/hf'

it('Adjust EQ Band moves a matrix high band down an octave from the frequency the console reports as 12k00', async () => {
	emulator.edit(hf, '12k00')
	const adjust = host.placeAction('delta-eq-band', { sel: '/mtx/1', band: 'h', parameter: 'frequency', frequency: -1 })
	await host.until(() => host.instance.stateHandler?.state?.get(hf) !== undefined)

	await adjust.press()

	await host.until(() => Math.abs(Number(emulator.get(hf).value) - 6000) < 60)
})

it('Set EQ Band sets the low band gain of a main', async () => {
	await host.placeAction('set-eq-band', { sel: '/main/1', band: 'l', parameter: 'gain', gain: -4.5 }).press()

	await host.until(() => emulator.get('/main/1/eq/lg').value === -4.5)
	expect(emulator.get('/main/1/eq/lg').value).toBe(-4.5)
})

it('Set EQ Band sets a whole-number gain', async () => {
	await host.placeAction('set-eq-band', { sel: '/main/1', band: 'l', parameter: 'gain', gain: 3 }).press()

	await host.until(() => emulator.get('/main/1/eq/lg').value === 3)
})
