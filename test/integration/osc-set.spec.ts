import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { InstanceStatus } from '@companion-module/base'
import { startEmulator, type Emulator } from '../../emulator/src/index.ts'
import { startFakeHost, suiteProtocol, useIntegrationTimers, type FakeHost, type PlacedAction } from './fake-host.ts'

let emulator: Emulator
let host: FakeHost

beforeEach(async () => {
	useIntegrationTimers()
	emulator = await startEmulator()
	// Without the prefetch, the module knows only the paths the actions load themselves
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

/** Presses the action and advances fake time until its callback has returned. */
async function pressAndWait(action: PlacedAction): Promise<void> {
	let done = false
	void action.press().then(() => (done = true))
	await host.until(() => done)
}

const fade = (ms: number) => ({ fadeDuration: ms, fadeAlgorithm: 'linear', fadeType: 'ease-in-out' })

it('Set OSC Value with a fade passes through the middle and ends at the target', async () => {
	emulator.edit('/ch/1/pan', '-100')
	const set = host.placeAction('set-osc-value', { path: '/ch/1/pan', value: 100, ...fade(1000) })
	await host.until(() => host.instance.stateHandler?.state?.get('/ch/1/pan') !== undefined)

	await set.press()
	await host.advance(300)
	expect(emulator.get('/ch/1/pan').value).toBeGreaterThan(-100)
	expect(emulator.get('/ch/1/pan').value).toBeLessThan(100)

	await host.until(() => emulator.get('/ch/1/pan').value === 100)
})

it('Adjust and Undo OSC Value work on a path nothing loaded before', async () => {
	emulator.edit('/ch/3/in/set/trim', '4')
	if (suiteProtocol === 'osc') expect(host.instance.stateHandler?.state?.get('/ch/3/in/set/trim')).toBeUndefined()
	await host.catchUp()

	// Pressed before the subscribe hook's Get is answered, so Adjust has to get and wait itself
	const adjust = host.placeAction('adjust-osc-value', { path: '/ch/3/in/set/trim', delta: 2.5 })
	await pressAndWait(adjust)
	await host.until(() => emulator.get('/ch/3/in/set/trim').value === 6.5)

	await pressAndWait(host.placeAction('undo-osc-adjust', { path: '/ch/3/in/set/trim', ...fade(0) }))
	await host.until(() => emulator.get('/ch/3/in/set/trim').value === 4)
})

it('Store OSC Value on /ch/1/fdr is restored by Restore Level on Ch 1', async () => {
	emulator.edit('/ch/1/fdr', '-7')
	const store = host.placeAction('store-osc-value', { path: '/ch/1/fdr' })
	await host.until(() => host.instance.stateHandler?.state?.get('/ch/1/fdr')?.at(-1)?.value === -7)
	await pressAndWait(store)

	if (suiteProtocol === 'osc') await host.until(() => emulator.status().holder !== undefined)
	emulator.edit('/ch/1/fdr', '0')
	await host.until(() => host.instance.stateHandler?.state?.get('/ch/1/fdr')?.at(-1)?.value === 0)

	await pressAndWait(host.placeAction('restore-fader', { sel: '/ch/1', ...fade(0) }))
	await host.until(() => emulator.get('/ch/1/fdr').value === -7)
})

it('Adjust OSC Value moves a colour from the colour the console shows', async () => {
	emulator.edit('/ch/5/col', '3')
	await host.advance(100)

	await pressAndWait(host.placeAction('adjust-osc-value', { path: '/ch/5/col', delta: 2 }))

	await host.until(() => emulator.get('/ch/5/col').value === 5)
})

it('Adjust OSC Value moves a colour from the colour last changed on the console', async () => {
	emulator.edit('/ch/5/col', '3')
	const adjust = host.placeAction('adjust-osc-value', { path: '/ch/5/col', delta: 1 })
	await host.until(() => host.instance.stateHandler?.state?.get('/ch/5/col') !== undefined)
	if (suiteProtocol === 'osc') await host.until(() => emulator.status().holder !== undefined)
	emulator.edit('/ch/5/col', '7')
	await host.until(() => host.instance.stateHandler?.state?.get('/ch/5/col')?.at(-1)?.value === 6)

	await pressAndWait(adjust)

	await host.until(() => emulator.get('/ch/5/col').value === 8)
})

it('Store and Restore OSC Value bring a connection index back', async () => {
	emulator.edit('/ch/5/in/conn/in', '12')
	await host.advance(100)
	await pressAndWait(host.placeAction('store-osc-value', { path: '/ch/5/in/conn/in' }))

	emulator.edit('/ch/5/in/conn/in', '20')
	await host.advance(100)
	await pressAndWait(host.placeAction('restore-osc-value', { path: '/ch/5/in/conn/in', ...fade(0) }))

	await host.until(() => emulator.get('/ch/5/in/conn/in').value === 12)
})
