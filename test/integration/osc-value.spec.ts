import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { InstanceStatus } from '@companion-module/base'
import { startEmulator, type Emulator } from '../../emulator/src/index.ts'
import { startFakeHost, suiteProtocol, useIntegrationTimers, type FakeHost, type PlacedAction } from './fake-host.ts'

let emulator: Emulator
let host: FakeHost

beforeEach(async () => {
	useIntegrationTimers()
	emulator = await startEmulator()
	// Without the prefetch, every value here comes from the OSC items' own Gets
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

const isGetReply = (address: string) => (entry: Emulator['log'][number]) =>
	entry.direction === 'out' && entry.peer === 'module' && entry.address === address && entry.args.length === 3

/** Presses the action and advances fake time until its callback has returned. */
async function pressAndWait(action: PlacedAction): Promise<unknown> {
	const pending = Symbol('pending')
	let result: unknown = pending
	void action.press().then((value) => (result = value))
	await host.until(() => result !== pending)
	return result
}

it('the OSC feedbacks follow a fader moved on the console', async () => {
	const above = host.placeFeedback('osc-value-matches', { path: '/ch/1/fdr', comparison: 'gt', value: '-5' })
	const value = host.placeFeedback('osc-value', { path: '/ch/1/fdr' })
	await host.until(() => above.value === true && value.value === 0)
	const replies = emulator.log.filter(isGetReply('/ch/1/fdr')).length

	if (suiteProtocol === 'osc') await host.until(() => emulator.status().holder !== undefined)
	emulator.edit('/ch/1/fdr', '-10')

	await host.until(() => above.value === false && value.value === -10)
	if (suiteProtocol === 'osc') expect(emulator.log.filter(isGetReply('/ch/1/fdr'))).toHaveLength(replies)
})

it('Read OSC Value returns the value from the console reply', async () => {
	emulator.edit('/ch/1/fdr', '-12')
	const read = host.placeAction('read-osc-value', { path: '/ch/1/fdr' })
	await host.advance(1000)
	const replies = emulator.log.filter(isGetReply('/ch/1/fdr')).length

	await expect(pressAndWait(read)).resolves.toBe(-12)
	if (suiteProtocol === 'osc') expect(emulator.log.filter(isGetReply('/ch/1/fdr')).length).toBeGreaterThan(replies)
})

it('Read OSC Value returns the stored value when the console does not answer', async () => {
	const read = host.placeAction('read-osc-value', { path: '/ch/1/fdr' })
	emulator.edit('/ch/1/fdr', '-12')
	await host.catchUp()
	await expect(pressAndWait(read)).resolves.toBe(-12)

	emulator.silence(true)
	emulator.edit('/ch/1/fdr', '-20')

	await expect(pressAndWait(read)).resolves.toBe(-12)
	if (suiteProtocol === 'osc')
		expect(host.logs.some((line) => line.level === 'warn' && line.message.includes('no answer for /ch/1/fdr'))).toBe(
			true,
		)
})

it('Read OSC Value and the OSC Value feedback give a colour as the console shows it', async () => {
	emulator.edit('/ch/5/col', '9')
	await host.advance(100)
	const value = host.placeFeedback('osc-value', { path: '/ch/5/col' })
	await expect(pressAndWait(host.placeAction('read-osc-value', { path: '/ch/5/col' }))).resolves.toBe(9)
	await host.until(() => value.value === 9)

	if (suiteProtocol === 'osc') await host.until(() => emulator.status().holder !== undefined)
	emulator.edit('/ch/5/col', '4')

	await host.until(() => value.value === 4)
})
