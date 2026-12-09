import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { InstanceStatus } from '@companion-module/base'
import { startEmulator, type Emulator } from 'behringer-wing-emulator'
import { startFakeHost, suiteProtocol, useIntegrationTimers, type FakeHost, type PlacedAction } from './fake-host.ts'

let emulator: Emulator
let host: FakeHost

beforeEach(async () => {
	useIntegrationTimers()
	emulator = await startEmulator()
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

async function pressAndWait(action: PlacedAction): Promise<void> {
	let done = false
	void action.press().then(() => (done = true))
	await host.until(() => done)
}

const route = (path: string) => [emulator.get(`${path}/grp`).value, emulator.get(`${path}/in`).value]
const outputSets = (since: number) =>
	emulator.log
		.filter((e) => e.time >= since && e.direction === 'in' && e.args.length > 0)
		.map((e) => (suiteProtocol === 'native' && e.address === 'native:set' ? String(e.args[0].value) : e.address))
		.filter((path) => path.startsWith('/io/out/'))
const warnings = () => host.logs.filter((line) => line.level === 'warn').map((line) => line.message)

// The module sends an output's source number as an OSC int, which the native port offsets by the node's minimum
// of 1, so the console routes the next source. The Emulator offsets no OSC int of `in`. Open check: Route Outputs.
const itRoutesNumbers = it.skipIf(suiteProtocol === 'native')

itRoutesNumbers('routes AES50 A 1-48 to USB and Card outputs 1-48 in one press', async () => {
	await pressAndWait(
		host.placeAction('route-outputs', { src: 'A', srcStart: 1, to: ['USB', 'CRD'], outStart: 1, count: 48 }),
	)

	await host.until(() => emulator.get('/io/out/CRD/48/in').value === 48)
	for (const group of ['USB', 'CRD']) {
		for (let n = 1; n <= 48; n++) {
			expect(route(`/io/out/${group}/${n}`)).toEqual(['A', n])
		}
	}
	expect(warnings()).toEqual([])
})

itRoutesNumbers('offsets the source numbers from Source Start and the outputs from Output Start', async () => {
	await pressAndWait(host.placeAction('route-outputs', { src: 'BUS', srcStart: 3, to: ['LCL'], outStart: 5, count: 2 }))

	await host.until(() => emulator.get('/io/out/LCL/6/in').value === 4)
	expect(route('/io/out/LCL/5')).toEqual(['BUS', 3])
	expect(route('/io/out/LCL/6')).toEqual(['BUS', 4])
})

itRoutesNumbers('takes the output groups from a comma-separated text', async () => {
	await pressAndWait(
		host.placeAction('route-outputs', { src: 'LCL', srcStart: 1, to: 'AES, A', outStart: 1, count: 2 }),
	)

	await host.until(() => emulator.get('/io/out/A/2/in').value === 2)
	expect(route('/io/out/AES/2')).toEqual(['LCL', 2])
	expect(route('/io/out/A/1')).toEqual(['LCL', 1])
})

itRoutesNumbers('sets the routes that fit and skips the rest with one warning', async () => {
	const since = Date.now()

	await pressAndWait(
		host.placeAction('route-outputs', { src: 'MTX', srcStart: 15, to: ['AES', 'USB'], outStart: 1, count: 4 }),
	)

	await host.until(() => emulator.get('/io/out/USB/2/in').value === 16)
	expect(outputSets(since)).toEqual([
		'/io/out/AES/1/grp',
		'/io/out/AES/1/in',
		'/io/out/AES/2/grp',
		'/io/out/AES/2/in',
		'/io/out/USB/1/grp',
		'/io/out/USB/1/in',
		'/io/out/USB/2/grp',
		'/io/out/USB/2/in',
	])
	expect(route('/io/out/AES/2')).toEqual(['MTX', 16])
	const warned = warnings().filter((message) => message.startsWith('Route Outputs'))
	expect(warned).toHaveLength(1)
	expect(warned[0]).toContain('AES')
	expect(warned[0]).toContain('USB')
})

it('switches the outputs off without touching their source numbers', async () => {
	emulator.edit('/io/out/LCL/1/grp', 'A')
	emulator.edit('/io/out/LCL/1/in', '7')
	const since = Date.now()

	await pressAndWait(host.placeAction('route-outputs', { src: 'OFF', srcStart: 1, to: ['LCL'], outStart: 1, count: 0 }))

	await host.until(() => emulator.get('/io/out/LCL/8/grp').value === 'OFF')
	expect(route('/io/out/LCL/1')).toEqual(['OFF', 7])
	expect(outputSets(since).every((path) => path.endsWith('/grp'))).toBe(true)
	expect(outputSets(since)).toHaveLength(8)
})
