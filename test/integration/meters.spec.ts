import { afterEach, expect, it, vi } from 'vitest'
import { InstanceStatus } from '@companion-module/base'
import { startEmulator, type Emulator, type LogEntry } from '../../emulator/src/index.ts'
import { METER_INTERVAL_MS } from '../../emulator/src/native-server.ts'
import { startFakeHost, suiteProtocol, useIntegrationTimers, type FakeHost } from './fake-host.ts'
import type { WingConfig } from '../../src/config.ts'

let emulator: Emulator | undefined
let host: FakeHost | undefined
/** The Emulator's meter log entries; its own log is a ring that the module's OSC startup burst overflows. */
let meterLog: LogEntry[] = []

async function start(
	config: Partial<WingConfig> = { disableMeterVariables: false, meterGroups: ['meters-ch'] },
): Promise<[Emulator, FakeHost]> {
	useIntegrationTimers()
	const emu = await startEmulator()
	emulator = emu
	meterLog = []
	emu.onLog((entry) => {
		if (entry.address.startsWith('meters:')) meterLog.push(entry)
	})
	const fake = await startFakeHost({
		consolePort: emu.port,
		nativePort: emu.nativePort,
		config: { meterPort: emu.nativePort, ...config },
	})
	host = fake
	await fake.until(() => fake.status.status === InstanceStatus.Ok)
	return [emu, fake]
}

afterEach(async () => {
	await host?.stop()
	await emulator?.stop()
	host = undefined
	emulator = undefined
	vi.useRealTimers()
})

const logged = (address: string, since = 0): number =>
	meterLog.filter((entry) => entry.address === address && entry.time >= since).length

/** In native mode the Meter Stream shares the module's one connection, so only a meter request shows it. */
const meterStreams = (): number => logged(suiteProtocol === 'native' ? 'meters:request' : 'meters:connect')

// Native mode has no connection of the Meter Stream's own to drop, refuse or replace
const itOwnMeterConnection = it.skipIf(suiteProtocol === 'native')

/** OSC never left OK since the module first reached it. */
const oscStayedOk = (fake: FakeHost): boolean => {
	const first = fake.statusHistory.findIndex((s) => s.status === InstanceStatus.Ok)
	return fake.statusHistory.slice(first).every((s) => s.status === InstanceStatus.Ok)
}

it('opens no meter connection and defines no meter variables while meter variables are off', async () => {
	const [, fake] = await start({ disableMeterVariables: true })
	await fake.advance(2_000)
	expect(meterStreams()).toBe(0)
	expect(Object.keys(fake.variableDefinitions).filter((id) => id.includes('_meter_'))).toEqual([])
})

it('opens no meter connection with no meter group selected', async () => {
	const [, fake] = await start({ disableMeterVariables: false, meterGroups: [] })
	await fake.advance(2_000)
	expect(meterStreams()).toBe(0)
	expect(Object.keys(fake.variableDefinitions).filter((id) => id.includes('_meter_'))).toEqual([])
})

it('meters every strip type with the default config', async () => {
	const [emu, fake] = await start({ disableMeterVariables: undefined, meterGroups: undefined })
	expect(fake.variableDefinitions.ch40_meter_out_l).toBeDefined()
	expect(fake.variableDefinitions.mtx8_meter_out_r).toBeDefined()
	emu.setMeter('mtx', 8, { outputRight: -6 })
	await fake.until(() => fake.variables.mtx8_meter_out_r === -6)
})

it('shows a level set on the console in the channel meter variable, rounded', async () => {
	const [emu, fake] = await start()
	expect(fake.variableDefinitions.ch1_meter_out_l).toEqual({ name: 'Channel 1 Meter Output Left' })
	emu.setMeter('ch', 1, { outputLeft: -12.3 })
	await fake.until(() => fake.variables.ch1_meter_out_l === -12.5)
	expect(fake.variables.ch1_meter_in_l).toBe(-90)
})

it('keeps the stream alive with a renewal about every 3 s', async () => {
	const [emu, fake] = await start()
	await fake.until(() => fake.variables.ch1_meter_out_l === -90)
	const since = Date.now()
	await fake.advance(30_000)
	emu.setMeter('ch', 2, -6)
	await fake.until(() => fake.variables.ch2_meter_out_r === -6)
	expect(logged('meters:renew', since)).toBeGreaterThanOrEqual(9)
	expect(logged('meters:renew', since)).toBeLessThanOrEqual(11)
	expect(logged('meters:expire')).toBe(0)
	expect(logged('meters:connect')).toBe(1)
})

itOwnMeterConnection(
	'floors the meters when the connection drops, reconnects and streams again while OSC stays OK',
	async () => {
		const [emu, fake] = await start()
		emu.setMeter('ch', 1, -10)
		await fake.until(() => fake.variables.ch1_meter_out_l === -10)

		const droppedAt = Date.now()
		await emu.meterFault('refuse')
		await emu.meterFault('none')
		await fake.until(() => fake.variables.ch1_meter_out_l === -90)
		await fake.until(() => logged('meters:connect', droppedAt) === 1)
		expect(Date.now() - droppedAt).toBeLessThanOrEqual(1_200)
		await fake.until(() => fake.variables.ch1_meter_out_l === -10)
		expect(oscStayedOk(fake)).toBe(true)
	},
)

itOwnMeterConnection('notices packets that stop on a live connection and asks again on a new one', async () => {
	const [emu, fake] = await start()
	emu.setMeter('ch', 1, -10)
	await fake.until(() => fake.variables.ch1_meter_out_l === -10)

	const mutedAt = Date.now()
	await emu.meterFault('mute')
	await fake.until(() => logged('meters:close', mutedAt) === 1)
	// The watchdog counts from the last packet, which can come up to one interval before the mute
	expect(Date.now() - mutedAt).toBeGreaterThanOrEqual(3_000 - METER_INTERVAL_MS)
	expect(fake.variables.ch1_meter_out_l).toBe(-90)
	await fake.until(() => logged('meters:request', mutedAt) === 1)

	await emu.meterFault('none')
	await fake.until(() => fake.variables.ch1_meter_out_l === -10)
	expect(oscStayedOk(fake)).toBe(true)
})

itOwnMeterConnection(
	'waits longer between retries while the console refuses meter connections, and OSC stays OK',
	async () => {
		const [emu, fake] = await start()
		emu.setMeter('ch', 1, -10)
		await fake.until(() => fake.variables.ch1_meter_out_l === -10)

		const refusedAt = Date.now()
		await emu.meterFault('refuse')
		// Retries at about 1, 3, 7 and 15 s; the next one waits 16 s
		await fake.advance(20_000)
		await emu.meterFault('none')
		await fake.until(() => logged('meters:connect', refusedAt) === 1, { timeout: 15_000 })
		const reconnectedAfter = Date.now() - refusedAt
		expect(reconnectedAfter).toBeGreaterThan(25_000)
		expect(reconnectedAfter).toBeLessThanOrEqual(32_000)
		await fake.until(() => fake.variables.ch1_meter_out_l === -10)
		expect(oscStayedOk(fake)).toBe(true)
		expect(fake.logs.filter((l) => l.level === 'warn' && l.message.includes('Meters'))).toHaveLength(1)
	},
)

it('closes the meter connection when the module stops and asks for nothing afterwards', async () => {
	const [emu, fake] = await start()
	await fake.until(() => fake.variables.ch1_meter_out_l === -90)
	await fake.stop()
	host = undefined
	await vi.waitFor(() => expect(logged('meters:close')).toBe(1))
	const stoppedAt = Date.now()
	await vi.advanceTimersByTimeAsync(10_000)
	expect(logged('meters:renew', stoppedAt) + logged('meters:request', stoppedAt)).toBe(0)
	expect(logged('meters:connect')).toBe(1)
	expect(emu.status().meters).toEqual([])
})

it('streams aux, bus, main and matrix meters into their variables from one request', async () => {
	const [emu, fake] = await start({
		disableMeterVariables: false,
		meterGroups: ['meters-ch', 'meters-aux', 'meters-bus', 'meters-main', 'meters-mtx'],
	})
	emu.setMeter('aux', 8, { outputRight: -3 })
	emu.setMeter('bus', 16, { inputLeft: -6 })
	emu.setMeter('main', 4, { outputLeft: -9.2 })
	emu.setMeter('mtx', 8, { inputRight: -12 })
	await fake.until(
		() =>
			fake.variables.aux8_meter_out_r === -3 &&
			fake.variables.bus16_meter_in_l === -6 &&
			fake.variables.main4_meter_out_l === -9 &&
			fake.variables.mtx8_meter_in_r === -12,
	)
	expect(fake.variables.aux8_meter_out_l).toBe(-90)
	expect(fake.variables.bus15_meter_in_l).toBe(-90)
	expect(fake.variables.main3_meter_out_l).toBe(-90)
	expect(fake.variables.mtx7_meter_in_r).toBe(-90)
	expect(fake.variableDefinitions.mtx8_meter_in_r).toEqual({ name: 'Matrix 8 Meter Input Right' })
	expect(logged('meters:request')).toBe(1)
})

const reportSizes = (emu: Emulator): string =>
	emu
		.status()
		.meters.map((report) => report.meters)
		.join()

it('streams the strip a Signal Present feedback watches while meter variables are off, and stops when it goes', async () => {
	const [emu, fake] = await start({ disableMeterVariables: true, prefetchVariablesOnStartup: false })
	const feedback = fake.placeFeedback('signal-present', { sel: '/bus/2', meter: 'out', threshold: -40 })
	await fake.until(() => reportSizes(emu) === '1')
	expect(feedback.value).toBe(false)

	emu.setMeter('bus', 2, -20)
	await fake.until(() => feedback.value === true)
	expect(Object.keys(fake.variables).filter((id) => id.includes('_meter_'))).toEqual([])

	emu.setMeter('bus', 2, -50)
	await fake.until(() => feedback.value === false)

	feedback.remove()
	await fake.until(() => (suiteProtocol === 'native' ? reportSizes(emu) === '' : logged('meters:close') === 1))
	await fake.advance(5_000)
	expect(logged('meters:connect')).toBe(1)
	expect(emu.status().meters).toEqual([])
})

it('shares one stream between the meter groups and a feedback, and keeps the groups when the feedback goes', async () => {
	const [emu, fake] = await start({
		disableMeterVariables: false,
		meterGroups: ['meters-ch'],
		prefetchVariablesOnStartup: false,
	})
	await fake.until(() => reportSizes(emu) === '40')
	const feedback = fake.placeFeedback('signal-present', { sel: '/main/1', meter: 'in', threshold: -40 })
	await fake.until(() => reportSizes(emu) === '41')

	emu.setMeter('ch', 1, -10)
	emu.setMeter('main', 1, -10)
	await fake.until(() => feedback.value === true && fake.variables.ch1_meter_out_l === -10)
	expect(fake.variables.main1_meter_in_l).toBeUndefined()

	feedback.remove()
	await fake.until(() => reportSizes(emu) === '40')
	emu.setMeter('ch', 1, -20)
	await fake.until(() => fake.variables.ch1_meter_out_l === -20)
})

it('keeps the request of a Signal Present feedback across a config change, and turns it off without a host', async () => {
	const [emu, fake] = await start({ disableMeterVariables: true, prefetchVariablesOnStartup: false })
	const feedback = fake.placeFeedback('signal-present', { sel: '/ch/5', meter: 'out', threshold: -40 })
	emu.setMeter('ch', 5, -10)
	await fake.until(() => feedback.value === true)

	await fake.instance.configUpdated({ ...fake.instance.config })
	await fake.until(() => logged('meters:connect') === 2 && reportSizes(emu) === '1')
	await fake.until(() => feedback.value === true)

	await fake.instance.configUpdated({ ...fake.instance.config, host: '' })
	await fake.until(() => feedback.value === false)
})

it('keeps Clip on for the hold time after a peak', async () => {
	const [emu, fake] = await start({ disableMeterVariables: true, prefetchVariablesOnStartup: false })
	const feedback = fake.placeFeedback('clip', { sel: '/ch/2', meter: 'in', threshold: -0.5, hold: 1_000 })
	await fake.until(() => reportSizes(emu) === '1')
	emu.setMeter('ch', 2, 0)
	await fake.until(() => feedback.value === true)
	emu.setMeter('ch', 2, -30)
	const droppedAt = Date.now()
	await fake.until(() => feedback.value === false)
	expect(Date.now() - droppedAt).toBeGreaterThanOrEqual(900)
	expect(Date.now() - droppedAt).toBeLessThanOrEqual(1_600)
})

it('turns Signal Present off when the meter packets stop', async () => {
	const [emu, fake] = await start({ disableMeterVariables: true, prefetchVariablesOnStartup: false })
	const feedback = fake.placeFeedback('signal-present', { sel: '/ch/5', meter: 'out', threshold: -40 })
	emu.setMeter('ch', 5, -10)
	await fake.until(() => feedback.value === true)
	await emu.meterFault('mute')
	await fake.until(() => feedback.value === false)
})
