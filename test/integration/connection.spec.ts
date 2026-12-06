import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { InstanceStatus } from '@companion-module/base'
import { startEmulator, type Emulator } from '../../emulator/src/index.ts'
import { startFakeHost, useIntegrationTimers, type FakeHost } from './fake-host.ts'

describe('connection', () => {
	let emulator: Emulator
	let host: FakeHost

	beforeEach(async () => {
		useIntegrationTimers()
		emulator = await startEmulator()
		host = await startFakeHost({ consolePort: emulator.port })
	})

	afterEach(async () => {
		await host.stop()
		await emulator.stop()
		vi.useRealTimers()
	})

	it('connects to the Emulator through the Console Port setting and reports OK', async () => {
		await host.until(() => host.status.status === InstanceStatus.Ok)

		// The startup prefetch can push the first probe out of the log, so wait for a later one.
		const probe = emulator.waitFor({ address: '/?', direction: 'in' }, { timeout: 5000, newOnly: true })
		await host.advance(2500)
		await expect(probe).resolves.toMatchObject({ address: '/?' })
	})

	it('reports a socket error in the status without logging it as {}', async () => {
		await host.until(() => host.status.status === InstanceStatus.Ok)

		host.instance.connection!.emit('error', new Error('EHOSTUNREACH'))

		expect(host.status).toEqual({ status: InstanceStatus.ConnectionFailure, message: 'EHOSTUNREACH' })
		expect(host.logs.map((line) => line.message)).not.toContain('{}')
	})

	it('logs the polled paths at debug level only', async () => {
		await host.until(() => host.status.status === InstanceStatus.Ok)
		host.instance.feedbackHandler!.subscriptions!.subscribePoll('/$ctl/lib/$scenes')

		host.instance.feedbackHandler!.startPolling()

		const polled = host.logs.filter((line) => line.message === '/$ctl/lib/$scenes')
		expect(polled.map((line) => line.level)).toEqual(['debug'])
	})

	it('sends the definitions once per state update', async () => {
		await host.until(() => host.status.status === InstanceStatus.Ok)
		const actions = vi.spyOn(host.instance, 'setActionDefinitions')
		const feedbacks = vi.spyOn(host.instance, 'setFeedbackDefinitions')
		const presets = vi.spyOn(host.instance, 'setPresetDefinitions')

		host.instance.stateHandler!.emit('update')

		expect([actions, feedbacks, presets].map((spy) => spy.mock.calls.length)).toEqual([1, 1, 1])
	})
})

describe.each(['', 'not-an-ip'])('connection with the host %j', (badHost) => {
	afterEach(() => {
		vi.useRealTimers()
	})

	it('stays at Bad Config and sends nothing, also when an action is pressed', async () => {
		useIntegrationTimers()
		const emulator = await startEmulator()
		const host = await startFakeHost({ consolePort: emulator.port, config: { host: badHost } })
		await host.placeAction('set-mute', { sel: '/ch/1', mute: 1 }).press()
		await host.advance(6000)

		expect(host.status).toEqual({ status: InstanceStatus.BadConfig, message: 'No host configured' })
		expect(emulator.log).toEqual([])

		await host.stop()
		await emulator.stop()
	})
})
