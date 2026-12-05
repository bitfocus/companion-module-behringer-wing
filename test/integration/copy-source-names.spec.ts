import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { InstanceStatus } from '@companion-module/base'
import { startEmulator, type Emulator } from '../../emulator/src/index.ts'
import { startFakeHost, useIntegrationTimers, type FakeHost, type PlacedAction } from './fake-host.ts'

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

async function pressAndWait(action: PlacedAction): Promise<void> {
	let done = false
	void action.press().then(() => (done = true))
	await host.until(() => done)
}

it('copies the names and colours of AES50 A 1-48 to USB and Card', async () => {
	for (let n = 1; n <= 48; n++) {
		emulator.edit(`/io/in/A/${n}/name`, `Mic ${n}`)
		emulator.edit(`/io/in/A/${n}/col`, String((n % 12) + 1))
	}

	await pressAndWait(host.placeAction('copy-source-names', { from: 'A', fromStart: 1, to: ['USB', 'CRD'], toStart: 1 }))

	for (const group of ['USB', 'CRD']) {
		await host.until(() => emulator.get(`/io/in/${group}/48/name`).value === 'Mic 48')
		for (let n = 1; n <= 48; n++) {
			expect(emulator.get(`/io/in/${group}/${n}/name`).value).toBe(`Mic ${n}`)
			expect(emulator.get(`/io/in/${group}/${n}/col`).ascii).toBe(String((n % 12) + 1))
		}
	}
	expect(emulator.get('/io/in/CRD/49/name').value).toBe('')
	expect(host.instance.stateHandler?.state?.get('/io/in/USB/7/name')?.[0]?.value).toBe('Mic 7')
})

it('adds the prefix and postfix to the copied names', async () => {
	emulator.edit('/io/in/A/1/name', 'Kick')
	emulator.edit('/io/in/A/2/name', 'Lead Vocal Left')

	await pressAndWait(
		host.placeAction('copy-source-names', {
			from: 'A',
			fromStart: 1,
			to: ['USB'],
			toStart: 1,
			count: 2,
			prefix: 'R ',
			postfix: ' 2',
		}),
	)

	await host.until(() => emulator.get('/io/in/USB/2/name').value !== '')
	expect(emulator.get('/io/in/USB/1/name').value).toBe('R Kick 2')
	expect(emulator.get('/io/in/USB/2/name').value).toBe('R Lead Vocal Lef')
})

it('sets nothing and warns when the console does not answer the reads', async () => {
	emulator.edit('/io/in/A/1/name', 'Kick')
	emulator.edit('/io/in/USB/1/name', 'Old')
	const copy = host.placeAction('copy-source-names', { from: 'A', fromStart: 1, to: ['USB'], toStart: 1, count: 1 })

	emulator.silence(true)
	await pressAndWait(copy)
	emulator.silence(false)
	await host.advance(500)

	expect(emulator.get('/io/in/USB/1/name').value).toBe('Old')
	expect(host.logs.some((line) => line.level === 'warn' && line.message.includes('Copy Source Names skipped'))).toBe(
		true,
	)
})
