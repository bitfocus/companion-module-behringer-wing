import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { InstanceStatus } from '@companion-module/base'
import { startEmulator, type Emulator, type LogEntry } from '../../emulator/src/index.ts'
import { startFakeHost, useIntegrationTimers, type FakeHost, type PlacedAction } from './fake-host.ts'

let emulator: Emulator
let host: FakeHost
let log: LogEntry[]

beforeEach(async () => {
	useIntegrationTimers()
	emulator = await startEmulator()
	log = []
	emulator.onLog((entry) => log.push(entry))
	host = await startFakeHost({
		consolePort: emulator.port,
		config: { protocol: 'native', meterPort: emulator.nativePort, prefetchVariablesOnStartup: false },
	})
	await host.until(() => host.status.status === InstanceStatus.Ok)
	await host.advance(1_000)
	log.length = 0
})

afterEach(async () => {
	await host.stop()
	await emulator.stop()
	vi.useRealTimers()
})

async function pressAndWait(action: PlacedAction): Promise<unknown> {
	const pending = Symbol('pending')
	let result: unknown = pending
	void action.press().then((value) => (result = value))
	await host.until(() => result !== pending)
	return result
}

const fade = (ms: number) => ({ fadeDuration: ms, fadeAlgorithm: 'linear', fadeType: 'ease-in-out' })
const near = (path: string, value: number) => () => Math.abs(Number(emulator.get(path).value) - value) < 0.05
const sets = (): string[] =>
	log.filter((entry) => entry.address === 'native:set').map((entry) => entry.args[0].value as string)
const reads = (): string[] =>
	log
		.filter((entry) => entry.address === 'native:read')
		.map((entry) => entry.args[0].value as string)
		.filter((path) => path !== '/$ctl/$stat/selidx')
const warnings = (text: string) => host.logs.filter((line) => line.level === 'warn' && line.message.includes(text))

it('Send OSC sets a float, an int, a string and an auto number natively', async () => {
	await host.placeAction('send-osc', { path: '/ch/1/fdr', type: 'float', value: '-3.5' }).press()
	await host.placeAction('send-osc', { path: '/ch/1/mute', type: 'int', value: '1' }).press()
	await host.placeAction('send-osc', { path: '/ch/1/name', type: 'string', value: 'Kick' }).press()
	await host.placeAction('send-osc', { path: '/ch/2/pan', type: 'auto', value: '25' }).press()

	await host.until(near('/ch/1/fdr', -3.5))
	await host.until(() => emulator.get('/ch/1/mute').value === 1)
	await host.until(() => emulator.get('/ch/1/name').value === 'Kick')
	await host.until(near('/ch/2/pan', 25))
})

it('Send OSC with no argument sends nothing and leaves the value from the mirror', async () => {
	emulator.edit('/ch/1/fdr', '-7')
	await host.until(() => host.instance.stateHandler?.state?.get('/ch/1/fdr')?.[0]?.value === -7)

	await pressAndWait(host.placeAction('send-osc', { path: '/ch/1/fdr', type: 'none', value: '' }))

	expect(sets()).toEqual([])
	expect(reads()).toEqual([])
})

it('Read OSC Value returns the mirror value without a request', async () => {
	emulator.edit('/ch/1/fdr', '-12')
	await host.until(() => host.instance.stateHandler?.state?.get('/ch/1/fdr')?.[0]?.value === -12)

	await expect(pressAndWait(host.placeAction('read-osc-value', { path: '/ch/1/fdr' }))).resolves.toBe(-12)
	await expect(pressAndWait(host.placeAction('read-osc-value', { path: '/ch/1/name' }))).resolves.toBe('')
	expect(reads()).toEqual([])
})

it('Set OSC Value with a fade passes through the middle and ends at the target', async () => {
	emulator.edit('/ch/1/pan', '-100')
	await host.until(() => host.instance.stateHandler?.state?.get('/ch/1/pan')?.[0]?.value === -100)
	const set = host.placeAction('set-osc-value', { path: '/ch/1/pan', value: 100, ...fade(1000) })

	await set.press()
	await host.advance(300)
	expect(emulator.get('/ch/1/pan').value).toBeGreaterThan(-100)
	expect(emulator.get('/ch/1/pan').value).toBeLessThan(100)

	await host.until(() => emulator.get('/ch/1/pan').value === 100)
})

it('Adjust and Undo OSC Value move a float by the amount and back', async () => {
	emulator.edit('/ch/3/in/set/trim', '4')
	await host.until(() => host.instance.stateHandler?.state?.get('/ch/3/in/set/trim')?.[0]?.value === 4)

	await pressAndWait(host.placeAction('adjust-osc-value', { path: '/ch/3/in/set/trim', delta: 2.5 }))
	await host.until(near('/ch/3/in/set/trim', 6.5))

	await pressAndWait(host.placeAction('undo-osc-adjust', { path: '/ch/3/in/set/trim', ...fade(0) }))
	await host.until(near('/ch/3/in/set/trim', 4))
})

it('Undo OSC Adjust returns a fader to +3.7 dB after the console stopped Adjust at +10 dB', async () => {
	const fdr = '/ch/40/fdr'
	emulator.edit(fdr, '3.7')
	await host.until(() => Math.abs(Number(host.instance.stateHandler?.state?.get(fdr)?.[0]?.value) - 3.7) < 0.05)

	await pressAndWait(host.placeAction('adjust-osc-value', { path: fdr, delta: 57 }))
	await host.until(near(fdr, 10))
	await pressAndWait(host.placeAction('undo-osc-adjust', { path: fdr, ...fade(0) }))

	await host.until(near(fdr, 3.7))
})

it('Adjust OSC Value moves an int', async () => {
	emulator.edit('/ch/5/col', '3')
	await host.advance(100)
	const before = Number(emulator.get('/ch/5/col').value)

	await pressAndWait(host.placeAction('adjust-osc-value', { path: '/ch/5/col', delta: 2 }))

	await host.until(() => Number(emulator.get('/ch/5/col').value) === before + 2)
})

it('Store and Restore OSC Value bring a fader back', async () => {
	emulator.edit('/ch/1/fdr', '-7')
	await host.until(() => host.instance.stateHandler?.state?.get('/ch/1/fdr')?.[0]?.value === -7)
	await pressAndWait(host.placeAction('store-osc-value', { path: '/ch/1/fdr' }))

	emulator.edit('/ch/1/fdr', '0')
	await host.until(() => host.instance.stateHandler?.state?.get('/ch/1/fdr')?.[0]?.value === 0)

	await pressAndWait(host.placeAction('restore-osc-value', { path: '/ch/1/fdr', ...fade(0) }))
	await host.until(near('/ch/1/fdr', -7))
})

it('the OSC feedbacks follow a value changed on the console', async () => {
	const above = host.placeFeedback('osc-value-matches', { path: '/ch/1/fdr', comparison: 'gt', value: '-5' })
	const value = host.placeFeedback('osc-value', { path: '/ch/1/fdr' })
	const name = host.placeFeedback('osc-value', { path: '/ch/4/name' })
	await host.until(() => above.value === true && value.value === 0 && name.value === '')

	emulator.edit('/ch/1/fdr', '-10')
	emulator.edit('/ch/4/name', 'Vox')

	await host.until(() => above.value === false && value.value === -10 && name.value === 'Vox')
	expect(reads()).toEqual([])
})

it.each(['/*S', '/?', '/#00ab12cd', '/ch/1/nothing'])('Send OSC to %s warns once and sends nothing', async (path) => {
	const send = host.placeAction('send-osc', { path, type: 'int', value: '1' })
	await pressAndWait(send)
	await pressAndWait(send)
	await pressAndWait(host.placeAction('read-osc-value', { path }))
	await host.advance(100)

	expect(sets()).toEqual([])
	expect(warnings(path)).toHaveLength(1)
})

it('Send OSC of name=value text to a node writes leaf by leaf, mdl first', async () => {
	await pressAndWait(host.placeAction('send-osc', { path: '/ch/2/eq', type: 'string', value: 'on=1,1g=3.5,mdl=STD,' }))

	await host.until(() => sets().length === 3)
	const written = log.filter((entry) => entry.address === 'native:set').map((entry) => entry.args)
	expect(written).toEqual([
		[
			{ type: 's', value: '/ch/2/eq/mdl' },
			{ type: 's', value: 'STD' },
		],
		[
			{ type: 's', value: '/ch/2/eq/on' },
			{ type: 'i', value: 1 },
		],
		[
			{ type: 's', value: '/ch/2/eq/1g' },
			{ type: 'f', value: 3.5 },
		],
	])
})

it('Send OSC of node text that changes the model sets each slot by its name in the new model', async () => {
	emulator.edit('/ch/40/eq/mdl', 'SOUL')
	await host.until(() => host.instance.stateHandler?.state?.get('/ch/40/eq/mdl')?.[0]?.value === 'SOUL')

	const text = 'on=1,mdl=STD,mix=100,lg=6,lf=200,lq=2,'
	await pressAndWait(host.placeAction('send-osc', { path: '/ch/40/eq', type: 'string', value: text }))
	await host.until(() => emulator.get('/ch/40/eq/mdl').value === 'STD')
	await host.advance(1_000)

	const written = log
		.filter((entry) => entry.address === 'native:set')
		.map(({ args }) => [args[0].value, args[1].value])
	expect(written).toEqual(
		expect.arrayContaining([
			['/ch/40/eq/lg', 6],
			['/ch/40/eq/lf', 200],
			['/ch/40/eq/lq', 2],
		]),
	)
	const mirror = (leaf: string) => Number(host.instance.stateHandler?.state?.get(`/ch/40/eq/${leaf}`)?.[0]?.value)
	expect(mirror('lg')).toBeCloseTo(6, 1)
	expect(mirror('lf')).toBeCloseTo(200, 1)
	expect(mirror('lq')).toBeCloseTo(2, 1)
})
