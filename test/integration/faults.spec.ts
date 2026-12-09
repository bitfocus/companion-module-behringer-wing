import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { InstanceStatus } from '@companion-module/base'
import { startEmulator, type Emulator } from '../../emulator/src/index.ts'
import { startFakeHost, suiteProtocol, useIntegrationTimers, type FakeHost } from './fake-host.ts'

let emulator: Emulator
let host: FakeHost

beforeEach(async () => {
	useIntegrationTimers()
	emulator = await startEmulator()
	host = await startFakeHost({ consolePort: emulator.port, nativePort: emulator.nativePort })
	await host.until(() => host.status.status === InstanceStatus.Ok)
})

afterEach(async () => {
	await host.stop()
	await emulator.stop()
	vi.useRealTimers()
})

it('silence drives the module to Disconnected after its Liveness timeout, and lifting it brings back OK', async () => {
	emulator.silence(true)
	const silencedAt = Date.now()
	const lastSentAt = emulator.log.findLast((entry) => entry.direction === 'out')?.time ?? silencedAt

	await host.until(() => host.status.status === InstanceStatus.Disconnected, { timeout: 10_000 })
	expect(Date.now() - lastSentAt).toBeGreaterThanOrEqual(5_000)
	expect(emulator.log.some((entry) => entry.direction === 'in' && entry.time >= silencedAt)).toBe(true)

	emulator.silence(false)

	await host.until(() => host.status.status === InstanceStatus.Ok, { timeout: 10_000 })
})

const eventsToModule = (address: string, since = 0): number =>
	emulator.log.filter(
		(entry) =>
			entry.time >= since &&
			entry.direction === 'out' &&
			entry.peer === 'module' &&
			entry.address === address &&
			entry.args.length === 1,
	).length

const renewalsSince = (since: number): number =>
	emulator.log.filter((entry) => entry.direction === 'in' && entry.address === '/*S' && entry.time >= since).length

/** Waits past the module's startup burst for a fresh renewal, leaving almost a full renewal interval ahead. */
async function justRenewed(): Promise<void> {
	await host.advance(1_000)
	const since = Date.now()
	await host.until(() => renewalsSince(since) > 0, { timeout: 10_000 })
	// The module sends each renewal more than once; a straggler would undo a steal.
	await host.advance(100)
}

it.skipIf(suiteProtocol === 'native')(
	'a stolen Subscription keeps console changes from the module until its next renewal',
	async () => {
		const muted = host.placeFeedback('mute', { sel: '/ch/1', mute: '1' })
		await host.until(() => muted.value === false)
		await justRenewed()

		emulator.stealSubscription()
		const stolenAt = Date.now()
		emulator.edit('/ch/1/mute', '1')
		await host.advance(5_000)

		expect(muted.value).toBe(false)
		expect(eventsToModule('/ch/1/mute', stolenAt)).toBe(0)

		await host.until(() => renewalsSince(stolenAt) > 0, { timeout: 10_000 })
		emulator.edit('/ch/1/mute', '0')
		emulator.edit('/ch/1/mute', '1')

		await host.until(() => muted.value === true)
		expect(eventsToModule('/ch/1/mute', stolenAt)).toBe(2)
	},
)

it('after a restart the module regains the Subscription and the values have survived', async () => {
	const muted = host.placeFeedback('mute', { sel: '/ch/1', mute: '1' })
	await host.until(() => muted.value === false)
	emulator.edit('/ch/1/name', 'Vox')
	if (suiteProtocol === 'osc') await justRenewed()

	emulator.restart(6_000)
	const restartedAt = Date.now()
	await host.until(() => host.status.status === InstanceStatus.Disconnected, { timeout: 10_000 })
	await host.until(() => host.status.status === InstanceStatus.Ok, { timeout: 10_000 })
	expect(Date.now() - restartedAt).toBeGreaterThanOrEqual(6_000)
	expect(emulator.get('/ch/1/name').ascii).toBe('Vox')

	const answeringAt = Date.now()
	if (suiteProtocol === 'osc') await host.until(() => renewalsSince(answeringAt) > 0, { timeout: 10_000 })
	emulator.edit('/ch/1/mute', '1')

	await host.until(() => muted.value === true)
	if (suiteProtocol === 'osc') expect(eventsToModule('/ch/1/mute', restartedAt)).toBe(1)
})
