import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { InstanceStatus } from '@companion-module/base'
import { startEmulator, type Emulator, type StartupState } from '../../emulator/src/index.ts'
import { startFakeHost, suiteProtocol, useIntegrationTimers, type FakeHost } from './fake-host.ts'

let emulator: Emulator
let host: FakeHost

async function start(state: StartupState = {}): Promise<void> {
	emulator = await startEmulator({ state })
	host = await startFakeHost({ consolePort: emulator.port, nativePort: emulator.nativePort })
	await host.until(() => host.status.status === InstanceStatus.Ok)
}

beforeEach(() => {
	useIntegrationTimers()
})

afterEach(async () => {
	await host.stop()
	await emulator.stop()
	vi.useRealTimers()
})

it("the module's scene list fills from the /$ctl/lib reply, so a scene can be recalled by name", async () => {
	emulator = await startEmulator({ state: { '/$ctl/lib/$scenes': 'Intro, Verse, Chorus' } })
	let listed = suiteProtocol === 'native'
	void emulator
		.waitFor({ address: '/$ctl/lib', direction: 'out' }, { timeout: 60_000 })
		.then(() => (listed = true))
		.catch(() => undefined)
	host = await startFakeHost({ consolePort: emulator.port, nativePort: emulator.nativePort })
	await host.until(() => listed && host.status.status === InstanceStatus.Ok)
	await host.advance(200)

	await host.placeAction('recall-scene-by-name', { sceneName: 'Verse' }).press()

	await host.until(() => emulator.get('/$ctl/lib/$action').ascii === 'GO')
	expect(emulator.get('/$ctl/lib/$actionidx').value).toBe(2)
})

it('a toggle Set Mute flips the channel mute on the console each press', async () => {
	await start()
	const toggle = host.placeAction('set-mute', { sel: '/ch/1', mute: '-1' })

	await toggle.press()
	await host.until(() => emulator.get('/ch/1/mute').value === 1)

	await toggle.press()
	await host.until(() => emulator.get('/ch/1/mute').value === 0)
	if (suiteProtocol === 'native') return
	const sets = emulator.log.filter((entry) => entry.address === '/ch/1/mute' && entry.args.length === 1)
	expect(sets.map((entry) => entry.args[0])).toEqual([
		{ type: 'i', value: -1 },
		{ type: 'i', value: -1 },
	])
})
