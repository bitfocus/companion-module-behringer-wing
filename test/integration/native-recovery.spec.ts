import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { randomUUID } from 'node:crypto'
import { InstanceStatus } from '@companion-module/base'
import { startEmulator, type Emulator, type LogEntry, type StartupState } from '../../emulator/src/index.ts'
import type { WingConfig } from '../../src/config.ts'
import { startFakeHost, useIntegrationTimers, type FakeHost } from './fake-host.ts'
import type { NativePort } from '../../src/native/native-port.ts'
import type { ConsoleMirror } from '../../src/native/console-mirror.ts'

let emulator: Emulator
let host: FakeHost
let log: LogEntry[]

async function start(state: StartupState = {}, config: Partial<WingConfig> = {}): Promise<void> {
	// The Node Map cache outlives a test, so every test gets a console of its own.
	emulator = await startEmulator({
		state: { '/$syscfg/$firmware': '3.1.1', '/$syscfg/$serial': randomUUID().slice(0, 32), ...state },
	})
	log = []
	emulator.onLog((entry) => log.push(entry))
	host = await startFakeHost({
		consolePort: emulator.port,
		config: { protocol: 'native', meterPort: emulator.nativePort, prefetchVariablesOnStartup: false, ...config },
	})
}

beforeEach(() => {
	useIntegrationTimers()
})

afterEach(async () => {
	await host.stop()
	await emulator.stop()
	vi.useRealTimers()
})

const port = (): NativePort => host.instance.session?.port as NativePort

const isOk = (): boolean => host.status.status === InstanceStatus.Ok

const walks = (): number =>
	log.filter((entry) => entry.address === 'native:define' && entry.args[0].value === '/').length

const rootReads = (): number =>
	log.filter((entry) => entry.address === 'native:read' && entry.args[0].value === '/').length

const infos = (text: string): string[] =>
	host.logs.filter((line) => line.level === 'info' && line.message.includes(text)).map((line) => line.message)

function restartOn(match: (entry: LogEntry) => boolean, ms = 1_000): void {
	const stop = emulator.onLog((entry) => {
		if (!match(entry)) return
		stop()
		emulator.restart(ms)
	})
}

/**
 * Fake time runs far ahead of the sockets, so a close the Emulator sent mid-request can reach the module only after
 * the next reconnect is due. This waits for it in real time.
 */
async function lost(): Promise<void> {
	const started = performance.now()
	while (port().remoteAddress !== undefined) {
		if (performance.now() - started > 2_000) throw new Error('The module still holds the connection')
		await new Promise<void>((resolve) => setImmediate(resolve))
	}
}

async function dropAndRecover(whileAway: () => void = () => undefined): Promise<void> {
	emulator.restart(2_000)
	await host.until(() => !isOk())
	whileAway()
	await host.until(isOk, { timeout: 20_000 })
}

describe('a dropped connection mid-session', () => {
	beforeEach(async () => {
		await start({ '/ch/40/mute': 1 })
		await host.until(isOk)
	})

	it('reconnects, and a value changed while down shows in variables and feedbacks', async () => {
		const muted = host.placeFeedback('mute', { sel: '/ch/40', mute: '1' })
		const low = host.placeFeedback('fader-level', { sel: '/ch/40', comparison: 'lt', level: -30 })
		await host.until(() => muted.value === true && low.value === false && host.variables.ch40_mute === 1)

		await dropAndRecover(() => {
			emulator.edit('/ch/40/mute', '0')
			emulator.edit('/ch/40/fdr', '-40')
		})

		await host.until(() => muted.value === false && low.value === true)
		expect(host.variables.ch40_mute).toBe(0)
		expect(host.variables.ch40_level).toBe(-40)
		expect(host.statusHistory.some(({ status }) => status === InstanceStatus.ConnectionFailure)).toBe(true)
	})

	it('reconnects after the console closes the connection and refuses new ones for a while', async () => {
		await emulator.meterFault('refuse')
		await host.until(() => !isOk())
		emulator.edit('/ch/40/mute', '0')
		await host.advance(3_000)
		await emulator.meterFault('none')

		await host.until(isOk, { timeout: 20_000 })
		await host.until(() => host.variables.ch40_mute === 0)
	})

	it('a console that stops answering shows no answer, and its changes show once it answers again', async () => {
		emulator.silence(true)
		await host.until(() => host.status.status === InstanceStatus.Disconnected, { timeout: 10_000 })
		emulator.silence(false)
		emulator.edit('/ch/40/mute', '0')

		await host.until(isOk, { timeout: 10_000 })
		await host.until(() => host.variables.ch40_mute === 0)
	})
})

describe('a drop during startup', () => {
	it('during the Node Map walk caches nothing, and the next connect walks the whole tree', async () => {
		await start({ '/ch/40/mute': 1 })
		let defines = 0
		restartOn((entry) => entry.address === 'native:define' && ++defines === 50)

		await host.until(() => defines === 50)
		await lost()
		expect(port().map).toBeUndefined()
		expect(port().read('/ch/40/mute')).toBeUndefined()

		await host.until(isOk, { timeout: 30_000 })
		await host.until(() => host.variables.ch40_mute === 1)
		expect(walks()).toBe(2)
		expect(port().mirror?.size).toBe(port().map?.leaves)
		expect(infos('from the cache')).toEqual([])
	})

	it('before the root read answers leaves the mirror unused, and the next connect takes the map from the cache', async () => {
		await start({ '/ch/40/mute': 1 })
		restartOn((entry) => entry.address === 'native:read' && entry.args[0].value === '/')

		await host.until(() => rootReads() === 1)
		await lost()
		expect(port().read('/ch/40/mute')).toBeUndefined()
		expect(host.variables.ch40_mute).toBeUndefined()

		await host.until(isOk, { timeout: 30_000 })
		await host.until(() => host.variables.ch40_mute === 1)
		expect(walks()).toBe(1)
		expect(rootReads()).toBe(2)
		expect(infos('from the cache')).toHaveLength(1)
		expect(port().mirror?.size).toBe(port().map?.leaves)
	})

	it('while the root read is half in leaves the mirror unused, and the next connect fills it whole', async () => {
		await start({ '/ch/40/mute': 1 })
		const wire = port() as unknown as { receive(chunk: Buffer): void }
		const receive = wire.receive.bind(wire)
		let partial: ConsoleMirror | undefined
		wire.receive = (chunk) => {
			const mirror = port().mirror
			if (!mirror || (partial && mirror !== partial)) return receive(chunk)
			if (partial) return
			partial = mirror
			receive(chunk.subarray(0, chunk.length >> 1))
			emulator.restart(1_000)
		}
		await host.until(() => partial !== undefined)
		expect(partial!.size).toBeGreaterThan(0)
		expect(partial!.size).toBeLessThan(port().map!.leaves)
		await lost()

		expect(port().read('/ch/40/mute')).toBeUndefined()
		expect(host.variables.ch40_mute).toBeUndefined()
		await host.until(isOk, { timeout: 30_000 })
		await host.until(() => host.variables.ch40_mute === 1)
		expect(port().mirror).not.toBe(partial)
		expect(port().mirror?.size).toBe(port().map?.leaves)
	})
})

describe('the Node Map cache on reconnect', () => {
	beforeEach(async () => {
		await start({ '/ch/1/dyn/mdl': 'COMP' })
		await host.until(isOk)
	})

	it('takes the map from the cache for the same console', async () => {
		await dropAndRecover()

		expect(walks()).toBe(1)
		expect(infos('from the cache')).toHaveLength(1)
	})

	it('walks again for another serial', async () => {
		await dropAndRecover(() => emulator.edit('/$syscfg/$serial', randomUUID().slice(0, 32)))

		expect(walks()).toBe(2)
		expect(infos('from the cache')).toEqual([])
	})

	it('walks again for another firmware', async () => {
		await dropAndRecover(() => emulator.edit('/$syscfg/$firmware', '3.1.2'))

		expect(walks()).toBe(2)
		expect(infos('from the cache')).toEqual([])
	})

	it('does not keep the slots of a model swapped while away for one with as many slots', async () => {
		emulator.edit('/ch/1/dyn/mdl', '9000C')
		await host.until(() => port().map?.idOf('/ch/1/dyn/fast') !== undefined)

		await dropAndRecover(() => emulator.edit('/ch/1/dyn/mdl', 'RED3'))

		await host.until(() => port().map?.idOf('/ch/1/dyn/att') !== undefined)
		expect(port().map?.idOf('/ch/1/dyn/fast')).toBeUndefined()
		expect(port().mirror?.get('/ch/1/dyn/att')?.type).toBe('f')
		expect(port().mirror?.size).toBe(port().map?.leaves)
	})
})

describe('a drop while a tree refresh is in flight', () => {
	beforeEach(async () => {
		await start({ '/ch/1/dyn/mdl': 'COMP' })
		await host.until(isOk)
	})

	it.each([
		['COMP', 'LA', '/ch/1/dyn/ingain', '/ch/1/dyn/knee'],
		['9000C', 'RED3', '/ch/1/dyn/att', '/ch/1/dyn/fast'],
	])('from %s to %s leaves a Node Map of the new model after the reconnect', async (from, to, added, gone) => {
		emulator.edit('/ch/1/dyn/mdl', from)
		await host.until(() => port().map?.idOf(gone) !== undefined)
		restartOn((entry) => entry.address === 'native:define' && entry.args[0].value === '/ch/1/dyn', 2_000)

		emulator.edit('/ch/1/dyn/mdl', to)
		await host.until(() => !isOk())
		await host.until(isOk, { timeout: 20_000 })

		await host.until(() => port().map?.idOf(added) !== undefined)
		expect(port().map?.idOf(gone)).toBeUndefined()
		expect(port().mirror?.size).toBe(port().map?.leaves)
	})

	it('a later model swap re-reads its node again', async () => {
		restartOn((entry) => entry.address === 'native:define' && entry.args[0].value === '/ch/1/dyn', 2_000)
		emulator.edit('/ch/1/dyn/mdl', 'LA')
		await host.until(() => !isOk())
		await host.until(isOk, { timeout: 20_000 })
		await host.until(() => port().map?.idOf('/ch/1/dyn/ingain') !== undefined)

		emulator.edit('/ch/1/dyn/mdl', 'COMP')

		await host.until(() => port().map?.idOf('/ch/1/dyn/knee') !== undefined)
		await host.until(() => port().mirror?.get('/ch/1/dyn/knee')?.type === 'i')
	})
})

describe('actions pressed while disconnected', () => {
	beforeEach(async () => {
		await start({ '/ch/40/mute': 1, '/ch/40/fdr': -10 })
		await host.until(() => isOk() && host.variables.ch40_mute === 1)
	})

	it('send nothing, then or after the reconnect, and the module shows the console', async () => {
		emulator.restart(3_000)
		await host.until(() => !isOk())
		log.length = 0

		const presses = [
			host.placeAction('set-mute', { sel: '/ch/40', mute: '0' }),
			host.placeAction('set-mute', { sel: '/ch/40', mute: '-1' }),
			host.placeAction('set-fader', { sel: '/ch/40', level: -30 }),
			host.placeAction('fader-delta', { sel: '/ch/40', delta: 5 }),
			host.placeAction('send-osc', { path: '/ch/40/pan', type: 'float', value: '20' }),
		].map(async (action) => action.press())
		await expect(Promise.all(presses)).resolves.toBeDefined()

		await host.until(isOk, { timeout: 20_000 })
		await host.advance(2_000)
		expect(log.filter((entry) => entry.address === 'native:set')).toEqual([])
		expect(emulator.get('/ch/40/mute').value).toBe(1)
		expect(emulator.get('/ch/40/fdr').value).toBe(-10)
		expect(host.variables.ch40_mute).toBe(1)
		expect(host.variables.ch40_level).toBe(-10)
	})

	it('work again once the connection is back', async () => {
		await dropAndRecover()

		await host.placeAction('set-mute', { sel: '/ch/40', mute: '0' }).press()

		await host.until(() => emulator.get('/ch/40/mute').value === 0 && host.variables.ch40_mute === 0)
	})
})

describe('meters on the native connection', () => {
	beforeEach(async () => {
		await start({}, { disableMeterVariables: false, meterGroups: ['meters-ch'] })
		await host.until(isOk)
	})

	it('resume after the console closes the connection', async () => {
		emulator.setMeter('ch', 1, { outputLeft: -12 })
		await host.until(() => host.variables.ch1_meter_out_l === -12)

		await emulator.meterFault('refuse')
		await host.until(() => host.variables.ch1_meter_out_l === -90)
		emulator.setMeter('ch', 1, { outputLeft: -20 })
		await host.advance(2_000)
		await emulator.meterFault('none')

		await host.until(isOk, { timeout: 20_000 })
		await host.until(() => host.variables.ch1_meter_out_l === -20, { timeout: 10_000 })
		expect(emulator.status().nativeClients).toBe(1)
		expect(emulator.status().meters).toHaveLength(1)
	})

	it('resume after a drop during the startup walk', async () => {
		emulator.setMeter('ch', 1, { outputLeft: -12 })
		await host.until(() => host.variables.ch1_meter_out_l === -12)
		let defines = 0
		restartOn((entry) => entry.address === 'native:define' && ++defines === 50)

		emulator.restart(2_000)
		await host.until(() => !isOk())
		emulator.edit('/$syscfg/$serial', randomUUID().slice(0, 32))
		await host.until(() => defines === 50, { timeout: 20_000 })
		await lost()
		await host.until(isOk, { timeout: 30_000 })

		expect(walks()).toBe(3)
		await host.until(() => host.variables.ch1_meter_out_l === -12, { timeout: 10_000 })
		expect(emulator.status().meters).toHaveLength(1)
	})
})
