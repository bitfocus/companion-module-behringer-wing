import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { InstanceStatus } from '@companion-module/base'
import { startEmulator, type Emulator, type LogEntry } from '../../emulator/src/index.ts'
import { startFakeHost, useIntegrationTimers, type FakeHost } from './fake-host.ts'
import type { NativePort } from '../../src/native/native-port.ts'
import { getStripIndexFromSelidx } from '../../src/actions/utils.ts'

const SELECTED = '/$ctl/$stat/selidx'

let emulator: Emulator
let host: FakeHost
let log: LogEntry[]

beforeEach(async () => {
	useIntegrationTimers()
	emulator = await startEmulator()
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

const nativeSets = (prefix: string): string[] =>
	log
		.filter((entry) => entry.address === 'native:set')
		.map((entry) => entry.args[0].value as string)
		.filter((path) => path.startsWith(prefix))

async function press(actionId: string, options: Record<string, unknown> = {}): Promise<void> {
	let done = false
	void host
		.placeAction(actionId, options as never)
		.press()
		.then(() => (done = true))
	await host.until(() => done)
}

it('copies the EQ of channel 1 to channel 2 over native, model first, with no node string', async () => {
	emulator.edit('/ch/1/eq/on', '1')
	emulator.edit('/ch/1/eq/mdl', 'SOUL')
	await host.until(() => port().map!.idOf('/ch/1/eq/lmg') !== undefined)
	await host.until(() => port().mirror!.get('/ch/1/eq/lmg') !== undefined)
	host.instance.session!.set('/ch/1/eq/lmg', 3)
	await host.until(() => port().mirror!.get('/ch/1/eq/lmg')?.value === 3)
	log.length = 0

	await press('copy-strip-settings', { sections: ['eq'], src: '/ch/1', dest: ['/ch/2'] })

	await host.until(() => emulator.get('/ch/2/eq/mdl').value === 'SOUL')
	expect(emulator.get('/ch/2/eq/on').value).toBe(1)
	const sets = nativeSets('/ch/2/eq')
	expect(sets[0]).toBe('/ch/2/eq/mdl')
	expect(sets).not.toContain('/ch/2/eq/$solo')
	expect(log.some((entry) => entry.address === '/ch/2/eq')).toBe(false)
	expect(port().mirror!.get('/ch/2/eq/on')?.value).toBe(1)
	await host.until(() => port().mirror!.get('/ch/2/eq/lmg')?.value === 3)
	expect(nativeSets('/ch/1')).toEqual([])
})

it('copies the dynamics, gate and filter of the selected channel and pastes them to the channel selected later', async () => {
	const select = async (index: string): Promise<number> => {
		const before = port().mirror!.get(SELECTED)?.value
		emulator.edit(SELECTED, index)
		await host.until(() => port().mirror!.get(SELECTED)?.value !== before)
		return getStripIndexFromSelidx(port().oscValue(SELECTED)![0])
	}
	const src = await select('3')
	emulator.edit(`/ch/${src}/dyn/mdl`, 'LA')
	emulator.edit(`/ch/${src}/gate/on`, '1')
	emulator.edit(`/ch/${src}/flt/lc`, '1')
	await host.until(() => port().map!.idOf(`/ch/${src}/dyn/ingain`) !== undefined)
	host.instance.session!.set(`/ch/${src}/dyn/ingain`, 50)
	await host.until(() => port().mirror!.get(`/ch/${src}/dyn/ingain`)?.value === 50)

	await press('copy-selected-strip-settings', { sections: ['dyn', 'gate', 'flt'] })
	const dest = await select('9')
	log.length = 0
	await press('paste-strip-settings-to-selected')

	await host.until(() => port().mirror!.get(`/ch/${dest}/dyn/ingain`)?.value === 50)
	expect(emulator.get(`/ch/${dest}/dyn/mdl`).value).toBe('LA')
	expect(emulator.get(`/ch/${dest}/gate/on`).value).toBe(1)
	expect(emulator.get(`/ch/${dest}/flt/lc`).value).toBe(1)
	expect(nativeSets(`/ch/${dest}/dyn`)[0]).toBe(`/ch/${dest}/dyn/mdl`)
})

it('pastes the slots of a model with more slots than the destination has, once the new definitions are in', async () => {
	emulator.edit('/ch/2/eq/mdl', 'SOUL')
	await host.until(() => port().map!.idOf('/ch/2/eq/heq') === undefined)
	host.instance.session!.set('/ch/1/eq/4g', 4)
	host.instance.session!.set('/ch/1/eq/heq', 'SHV')
	await host.until(() => port().mirror!.get('/ch/1/eq/4g')?.value === 4)
	log.length = 0

	await press('copy-strip-settings', { sections: ['eq'], src: '/ch/1', dest: ['/ch/2'] })

	await host.until(() => port().mirror!.get('/ch/2/eq/4g')?.value === 4)
	expect(emulator.get('/ch/2/eq/mdl').value).toBe('STD')
	expect(port().mirror!.get('/ch/2/eq/heq')?.value).toBe('SHV')
	expect(nativeSets('/ch/2/eq')[0]).toBe('/ch/2/eq/mdl')
})
