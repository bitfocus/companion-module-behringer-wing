import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { InstanceStatus } from '@companion-module/base'
import { startEmulator, type Emulator } from '../../emulator/src/index.ts'
import { startFakeHost, useIntegrationTimers, type FakeHost } from './fake-host.ts'

let emulator: Emulator
let host: FakeHost

beforeEach(async () => {
	useIntegrationTimers()
	emulator = await startEmulator({ state: { '/$ctl/lib/$scenes': 'Intro, Verse, Chorus' } })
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

const sceneChoices = (): string[] | undefined =>
	host.instance.stateHandler?.state?.namedChoices.scenes.map((choice) => choice.label)

it('the scene choices fill from the Emulator library at connect', async () => {
	await host.until(() => sceneChoices()?.length === 3)

	expect(sceneChoices()).toEqual(['Intro', 'Verse', 'Chorus'])
	expect(host.instance.stateHandler?.state?.sceneNameToIdMap.get('Chorus')).toBe(3)
})

it('placing a scene recall action reads the library again', async () => {
	await host.until(() => sceneChoices()?.length === 3)
	expect(emulator.edit('/$ctl/lib/$scenes', 'Intro, Verse, Bridge, Chorus').problem).toBeUndefined()

	host.placeAction('recall-scene-by-name', { sceneName: 'Bridge' })

	await host.until(() => sceneChoices()?.length === 4)
	expect(sceneChoices()).toEqual(['Intro', 'Verse', 'Bridge', 'Chorus'])
})

it('a library change at the console sends the first scene name, and the module reads the library again', async () => {
	await host.until(() => sceneChoices()?.length === 3)
	emulator.clearLog()

	emulator.edit('/$ctl/lib/$scenes', 'Verse, Intro, Chorus')

	await host.until(() => sceneChoices()?.[0] === 'Verse')
	const event = emulator.log.find(
		(entry) => entry.address === 'native:event' && entry.args[0].value === '/$ctl/lib/$scenes',
	)
	expect(event?.args[1]).toEqual({ type: 's', value: 'Verse' })
	expect(sceneChoices()).toEqual(['Verse', 'Intro', 'Chorus'])
})
