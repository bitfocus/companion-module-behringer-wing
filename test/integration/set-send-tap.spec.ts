import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { InstanceStatus } from '@companion-module/base'
import { startEmulator, type Emulator } from '../../emulator/src/index.ts'
import { startFakeHost, useIntegrationTimers, type FakeHost } from './fake-host.ts'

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

it('sets the mode of a channel send to a bus, and the Send Tap feedback follows', async () => {
	const group = host.placeFeedback('send-tap', { src: '/ch/1', dest: '/bus/3', tap: 'GRP' })

	await host.placeAction('set-send-tap', { src: '/ch/1', dest: '/bus/3', tap: 'GRP' }).press()

	await host.until(() => emulator.get('/ch/1/send/3/mode').value === 'GRP')
	await host.until(() => group.value === true)
})

it('sets the pre switch of a bus send to a main', async () => {
	const pre = host.placeFeedback('send-tap', { src: '/bus/2', dest: '/main/1', tap: 'PRE' })

	await host.placeAction('set-send-tap', { src: '/bus/2', dest: '/main/1', tap: 'PRE' }).press()
	await host.until(() => emulator.get('/bus/2/main/1/pre').value === 1)
	await host.until(() => pre.value === true)

	await host.placeAction('set-send-tap', { src: '/bus/2', dest: '/main/1', tap: 'POST' }).press()
	await host.until(() => emulator.get('/bus/2/main/1/pre').value === 0)
	await host.until(() => pre.value === false)
})

it('sends nothing for Group on a send that only has a pre switch', async () => {
	const before = emulator.log.length

	await host.placeAction('set-send-tap', { src: '/ch/1', dest: '/main/1', tap: 'GRP' }).press()

	await host.until(() => host.status.status === InstanceStatus.Ok)
	expect(emulator.log.slice(before).filter((e) => e.direction === 'in' && e.args.length > 0)).toEqual([])
})
