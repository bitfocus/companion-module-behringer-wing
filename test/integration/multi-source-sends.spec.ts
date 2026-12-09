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

const level = (path: string) => Number(emulator.get(path).value)

it('sets the send level of every picked source to the destination in one press', async () => {
	await host
		.placeAction('set-send-fader', { src: ['/ch/1', '/ch/2', '/aux/1'], dest: '/bus/3', level: -10, fadeDuration: 0 })
		.press()

	await host.until(() =>
		['/ch/1/send/3/lvl', '/ch/2/send/3/lvl', '/aux/1/send/3/lvl'].every((path) => Math.abs(level(path) + 10) < 0.1),
	)
})

it('sets the sends that exist when some picked sources cannot reach the destination', async () => {
	const since = Date.now()

	await host.placeAction('set-send-mute', { src: ['/main/1', '/bus/2', '/ch/4'], dest: '/bus/1', mute: '0' }).press()

	await host.until(() => emulator.get('/bus/2/send/1/on').value === 1 && emulator.get('/ch/4/send/1/on').value === 1)
	const setPaths = emulator.log
		.filter((e) => e.time >= since && e.direction === 'in' && e.args.length > 0)
		.map((e) => (suiteProtocol === 'native' && e.address === 'native:set' ? String(e.args[0].value) : e.address))
	expect(setPaths.filter((path) => /\/(send|main)\//.test(path))).toEqual(['/bus/2/send/1/on', '/ch/4/send/1/on'])
})

it('puts every picked send on the tap each send offers', async () => {
	await host.placeAction('set-send-tap', { src: ['/ch/1', '/bus/2', '/main/1'], dest: '/mtx/2', tap: 'PRE' }).press()

	await host.until(
		() =>
			emulator.get('/ch/1/send/MX2/mode').value === 'PRE' &&
			emulator.get('/bus/2/send/MX2/pre').value === 1 &&
			emulator.get('/main/1/send/MX2/pre').value === 1,
	)
})

// The Emulator serves the captured show's read-only flags, where these send pans are read-only, but default values
it.skipIf(suiteProtocol === 'native')('centres the panorama of every picked send', async () => {
	emulator.edit('/ch/5/send/MX1/pan', '40')
	emulator.edit('/ch/6/send/MX1/pan', '-40')

	await host
		.placeAction('set-send-panorama', { src: ['/ch/5', '/ch/6'], dest: '/mtx/1', pan: 0, fadeDuration: 0 })
		.press()

	await host.until(() => level('/ch/5/send/MX1/pan') === 0 && level('/ch/6/send/MX1/pan') === 0)
})
