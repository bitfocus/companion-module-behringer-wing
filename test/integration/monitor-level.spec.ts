import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { InstanceStatus } from '@companion-module/base'
import { startEmulator, type Emulator } from '../../emulator/src/index.ts'
import { WingModel } from '../../src/models/types.ts'
import { startFakeHost, suiteProtocol, useIntegrationTimers, type FakeHost } from './fake-host.ts'

let emulator: Emulator
let host: FakeHost
let stopRack: () => void

const SET = '/cfg/mon/2/lvl'
const LEVEL = '/cfg/mon/2/$lvl'
const instant = { fadeDuration: 0, fadeAlgorithm: 'linear', fadeType: 'ease-in-out' }

beforeEach(async () => {
	useIntegrationTimers()
	emulator = await startEmulator()
	// The Emulator's schema comes from a Compact, which has no path to set the level on. This stands in for a Rack.
	stopRack = emulator.onLog(({ address, direction, args }) => {
		if (address === SET && direction === 'in' && args.length > 0) emulator.edit(LEVEL, String(args[0].value))
	})
	host = await startFakeHost({
		consolePort: emulator.port,
		nativePort: emulator.nativePort,
		config: { model: WingModel.Rack },
	})
	await host.until(() => host.status.status === InstanceStatus.Ok)
	if (suiteProtocol === 'osc') await host.until(() => emulator.status().holder !== undefined)
})

afterEach(async () => {
	stopRack()
	await host.stop()
	await emulator.stop()
	vi.useRealTimers()
})

it('the monitor level variables follow the console', async () => {
	emulator.edit('/cfg/mon/1/$lvl', '-20')
	emulator.edit(LEVEL, '-33.3')
	await host.until(() => host.variables.mon1_level === -20 && host.variables.mon2_level === -33.3)

	emulator.edit(LEVEL, '-oo')
	await host.until(() => host.variables.mon2_level === '-oo')
})

// A native set needs the path in the console's own definitions, which the Emulator takes from a Compact
describe.skipIf(suiteProtocol === 'native')('over OSC', () => {
	it('adds up quick turns of Adjust Monitor Level and shows the level it reached', async () => {
		emulator.edit(LEVEL, '-20')
		await host.until(() => host.variables.mon2_level === -20)

		const adjust = host.placeAction('adjust-monitor-level', { delta: 1, ...instant })
		for (let turn = 0; turn < 8; turn++) {
			await adjust.press()
			await host.advance(20)
		}

		await host.until(() => host.variables.mon2_level === -12)
		expect(emulator.get(LEVEL).value).toBeCloseTo(-12)
	})

	it('shows the end of a fade even when the console sends no events for it', async () => {
		emulator.edit(LEVEL, '-20')
		await host.until(() => host.variables.mon2_level === -20)
		emulator.stealSubscription()

		await host.placeAction('set-monitor-level', { level: -5, ...instant, fadeDuration: 1000 }).press()

		await host.until(() => host.variables.mon2_level === -5)
	})
})
