import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { InstanceStatus } from '@companion-module/base'
import { startEmulator, type Emulator, type LogEntry } from '../../emulator/src/index.ts'
import { startFakeHost, useIntegrationTimers, type FakeHost } from './fake-host.ts'
import type { NativePort } from '../../src/native/native-port.ts'

let emulator: Emulator
let host: FakeHost
let log: LogEntry[]

beforeEach(async () => {
	useIntegrationTimers()
	emulator = await startEmulator({ state: { '/ch/1/in/conn/grp': 'A' } })
	log = []
	emulator.onLog((entry) => log.push(entry))
	host = await startFakeHost({
		consolePort: emulator.port,
		config: { protocol: 'native', meterPort: emulator.nativePort, prefetchVariablesOnStartup: false },
	})
	await host.until(() => host.status.status === InstanceStatus.Ok)
})

afterEach(async () => {
	await host.stop()
	await emulator.stop()
	vi.useRealTimers()
})

const port = (): NativePort => host.instance.session?.port as NativePort

const refreshLogs = (): string[] =>
	host.logs.filter((line) => line.level === 'info' && line.message.startsWith('Re-reading')).map((l) => l.message)

it('a dyn model swap moves the slot paths to the new model and drops the slots it no longer has', async () => {
	const inputGain = host.placeFeedback('osc-value', { path: '/ch/1/dyn/ingain' })
	const knee = host.placeFeedback('osc-value', { path: '/ch/1/dyn/knee' })
	await host.until(() => typeof knee.value === 'number')
	expect(inputGain.value).toBeNull()
	const map = port().map!
	const thr = map.idOf('/ch/1/dyn/thr')
	const det = map.idOf('/ch/1/dyn/det')
	expect(thr).toBeDefined()
	expect(port().mirror!.size).toBe(map.leaves)

	emulator.edit('/ch/1/dyn/mdl', 'LA')

	await host.until(() => port().map!.idOf('/ch/1/dyn/ingain') !== undefined)
	await host.until(() => port().mirror!.size === port().map!.leaves)
	expect(port().map!.idOf('/ch/1/dyn/ingain')).toBe(thr)
	expect(port().map!.idOf('/ch/1/dyn/thr')).toBeUndefined()
	expect(port().map!.idOf('/ch/1/dyn/det')).toBeUndefined()
	expect(port().mirror!.get('/ch/1/dyn/mode')?.type).toBe('s')
	await host.until(() => typeof inputGain.value === 'number' && knee.value === null)

	emulator.edit('/ch/1/dyn/mdl', 'COMP')

	await host.until(() => port().map!.idOf('/ch/1/dyn/det') === det)
	await host.until(() => port().mirror!.get('/ch/1/dyn/knee')?.type === 'i')
	await host.until(() => typeof knee.value === 'number' && inputGain.value === null)
	expect(port().mirror!.size).toBe(port().map!.leaves)
	expect(refreshLogs()).toHaveLength(2)
})

it('an input group of OFF removes the headamp gain, and a group back restores it with its value', async () => {
	const gain = port().map!.idOf('/ch/1/in/set/$g')
	expect(gain).toBeDefined()
	expect(port().mirror!.get('/ch/1/in/set/$g')).toBeDefined()

	emulator.edit('/ch/1/in/conn/grp', 'OFF')

	await host.until(() => port().map!.idOf('/ch/1/in/set/$g') === undefined)
	await host.until(() => port().mirror!.size === port().map!.leaves)
	expect(port().mirror!.valueOf(gain!)).toBeUndefined()

	emulator.edit('/ch/1/in/conn/grp', 'B')

	await host.until(() => port().map!.idOf('/ch/1/in/set/$g') === gain)
	await host.until(() => port().mirror!.get('/ch/1/in/set/$g') !== undefined)
	expect(refreshLogs()).toHaveLength(2)
})

it('a path that leaves the Node Map clears its variables and feedbacks, as at a connect without it', async () => {
	const threshold = host.placeFeedback('osc-value', { path: '/ch/1/dyn/thr' })
	await host.until(() => host.variables.ch1_gain === 0 && typeof threshold.value === 'number')

	emulator.edit('/ch/1/in/conn/grp', 'OFF')
	emulator.edit('/ch/1/dyn/mdl', 'LA')

	await host.until(() => host.variables.ch1_gain === undefined)
	await host.until(() => threshold.value === null)

	emulator.edit('/ch/1/in/conn/grp', 'B')

	await host.until(() => host.variables.ch1_gain === 0)
})

it('an event for an id the Node Map lacks walks the whole tree again', async () => {
	const map = port().map!
	map.replaceChildren(map.idOf('/ch/7/eq')!, [])
	expect(map.idOf('/ch/7/eq/on')).toBeUndefined()
	let heard = 0
	port().on('heard', () => heard++)

	emulator.edit('/ch/7/eq/on', '1')

	await host.until(() => port().mirror?.get('/ch/7/eq/on')?.value === 1)
	expect(heard).toBeGreaterThan(1)
	expect(port().map).not.toBe(map)
	expect(port().mirror!.size).toBe(port().map!.leaves)
	expect(refreshLogs()).toEqual([expect.stringMatching(/^Re-reading the whole tree: unknown id/)])
})

it('a value of another type than defined re-reads its node', async () => {
	const map = port().map!
	const eq = map.idOf('/ch/8/eq')!
	const on = map.definition('/ch/8/eq/on')!
	const siblings = [...map.childrenOf(eq)].map((id) => map.definitionOf(id)!)
	map.replaceChildren(
		eq,
		siblings.map((definition) => (definition.id === on.id ? { ...definition, type: 'string' as const } : definition)),
	)

	emulator.edit('/ch/8/eq/on', '1')

	await host.until(() => port().map!.definition('/ch/8/eq/on')?.type === 'int')
	expect(port().map).toBe(map)
	expect(port().mirror?.get('/ch/8/eq/on')?.value).toBe(1)
	expect(refreshLogs()).toEqual(["Re-reading /ch/8/eq: /ch/8/eq/on came as 'i', defined as string"])
})
