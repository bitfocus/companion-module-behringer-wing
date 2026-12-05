import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { InstanceStatus } from '@companion-module/base'
import { startEmulator, type Emulator } from '../../emulator/src/index.ts'
import { startFakeHost, useIntegrationTimers, type FakeHost } from './fake-host.ts'

let emulator: Emulator
let host: FakeHost

beforeEach(async () => {
	useIntegrationTimers()
	emulator = await startEmulator()
	host = await startFakeHost({ consolePort: emulator.port, config: { prefetchVariablesOnStartup: false } })
	await host.until(() => host.status.status === InstanceStatus.Ok)
})

afterEach(async () => {
	await host.stop()
	await emulator.stop()
	vi.useRealTimers()
})

const nodeSets = (address: string) =>
	emulator.log.filter(
		(entry) =>
			entry.direction === 'in' &&
			entry.address === address &&
			entry.args[0]?.type === 's' &&
			entry.args[0].value !== '*',
	)

/** Presses the action and advances fake time until its callback has returned. */
async function press(options: Record<string, unknown>): Promise<void> {
	let done = false
	void host
		.placeAction('copy-strip-settings', options as never)
		.press()
		.then(() => (done = true))
	await host.until(() => done)
}

it('copies the EQ of a channel to the chosen channels', async () => {
	emulator.edit('/ch/1/eq/on', '1')
	emulator.edit('/ch/1/eq/mdl', 'SOUL')
	emulator.edit('/ch/1/eq/mix', '80')

	await press({ kind: 'ch', chSection: 'eq', 'src-ch': '/ch/1', 'dest-ch': ['/ch/2', '/ch/5'] })

	for (const ch of [2, 5]) {
		await host.until(() => emulator.get(`/ch/${ch}/eq/mdl`).value === 'SOUL')
		expect(emulator.get(`/ch/${ch}/eq/on`).value).toBe(1)
		expect(emulator.get(`/ch/${ch}/eq/mix`).value).toBe(80)
	}
	expect(emulator.get('/ch/3/eq/mdl').value).toBe('STD')
})

it('copies the dynamics of a bus to another bus', async () => {
	emulator.edit('/bus/1/dyn/mdl', 'B160')
	emulator.edit('/bus/1/dyn/gain', '6')

	await press({ kind: 'bus', section: 'dyn', 'src-bus': '/bus/1', 'dest-bus': ['/bus/4'] })

	await host.until(() => emulator.get('/bus/4/dyn/mdl').value === 'B160')
	expect(emulator.get('/bus/4/dyn/gain').value).toBe(6)
})

it('leaves the source alone when it is among the destinations', async () => {
	await press({ kind: 'ch', chSection: 'gate', 'src-ch': '/ch/1', 'dest-ch': ['/ch/1', '/ch/2'] })

	await host.until(() => nodeSets('/ch/2/gate').length === 1)
	expect(nodeSets('/ch/1/gate')).toEqual([])
})

it('updates the feedbacks on the destinations', async () => {
	const eqOn = host.placeFeedback('processing-on', { sel: '/ch/2', process: 'eq' })
	await host.until(() => eqOn.value === false)
	emulator.edit('/ch/1/eq/on', '1')

	await press({ kind: 'ch', chSection: 'eq', 'src-ch': '/ch/1', 'dest-ch': ['/ch/2'] })

	await host.until(() => eqOn.value === true)
})

it('warns and sets nothing when the console does not send the source settings', async () => {
	emulator.silence(true)

	await press({ kind: 'ch', chSection: 'flt', 'src-ch': '/ch/1', 'dest-ch': ['/ch/2'] })

	expect(host.logs.some((line) => line.level === 'warn' && line.message.includes('/ch/1/flt'))).toBe(true)
	expect(nodeSets('/ch/2/flt')).toEqual([])
})
