import { afterEach, beforeEach, it, vi } from 'vitest'
import { InstanceStatus } from '@companion-module/base'
import { startEmulator, type Emulator } from '../../emulator/src/index.ts'
import { startFakeHost, suiteProtocol, useIntegrationTimers, type FakeHost } from './fake-host.ts'

let emulator: Emulator
let host: FakeHost

beforeEach(async () => {
	useIntegrationTimers()
	emulator = await startEmulator()
	// Without the prefetch, nothing queues ahead of the test's edits and presses on a slow machine
	host = await startFakeHost({
		consolePort: emulator.port,
		nativePort: emulator.nativePort,
		config: { prefetchVariablesOnStartup: false },
	})
	await host.until(() => host.status.status === InstanceStatus.Ok)
})

afterEach(async () => {
	await host.stop()
	await emulator.stop()
	vi.useRealTimers()
})

const fdr = '/ch/40/fdr'
const near = (path: string, value: number) => () => Math.abs(Number(emulator.get(path).value) - value) < 0.05
const known = (path: string, value: number) => () =>
	Math.abs(Number(host.instance.stateHandler?.state?.get(path)?.[0]?.value) - value) < 0.05

const instant = { fadeDuration: 0, fadeAlgorithm: 'linear', fadeType: 'ease-in-out' }

it('Undo Level Adjust returns a fader to +3.7 dB after Adjust stopped at +10 dB', async () => {
	const adjust = host.placeAction('fader-delta', { sel: '/ch/40', delta: 57, ...instant })
	const undo = host.placeAction('undo-fader-delta', { sel: '/ch/40', ...instant })
	if (suiteProtocol === 'osc') await host.until(() => emulator.status().holder !== undefined)
	emulator.edit(fdr, '3.7')
	await host.until(known(fdr, 3.7))

	await adjust.press()
	await host.until(near(fdr, 10))
	await host.until(known(fdr, 10))
	await undo.press()

	await host.until(near(fdr, 3.7))
})

it('Undo OSC Adjust returns a fader to +3.7 dB after the console stopped Adjust at +10 dB', async () => {
	const adjust = host.placeAction('adjust-osc-value', { path: fdr, delta: 57 })
	const undo = host.placeAction('undo-osc-adjust', { path: fdr, ...instant })
	if (suiteProtocol === 'osc') await host.until(() => emulator.status().holder !== undefined)
	emulator.edit(fdr, '3.7')
	await host.until(known(fdr, 3.7))

	let adjusted = false
	void adjust.press().then(() => (adjusted = true))
	await host.until(() => adjusted)
	await host.until(known(fdr, 10))
	await undo.press()

	await host.until(near(fdr, 3.7))
})
