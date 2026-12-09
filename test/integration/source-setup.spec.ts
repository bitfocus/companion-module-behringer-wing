import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { InstanceStatus, type CompanionOptionValues } from '@companion-module/base'
import { startEmulator, type Emulator } from '../../emulator/src/index.ts'
import { startFakeHost, useIntegrationTimers, type FakeHost, type PlacedAction } from './fake-host.ts'
import { createPresets } from '../../src/presets/index.ts'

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

async function pressAndWait(action: PlacedAction): Promise<void> {
	let done = false
	void action.press().then(() => (done = true))
	await host.until(() => done)
}

it('sets the name, colour, icon and tags of one source on the console', async () => {
	await pressAndWait(host.placeAction('set-source-name', { group: 'B', source: 5, name: 'Bass DI' }))
	await pressAndWait(host.placeAction('set-source-colour', { group: 'B', source: 5, colour: '6' }))
	await pressAndWait(host.placeAction('set-source-icon', { group: 'B', source: 5, icon: '12' }))
	await pressAndWait(host.placeAction('set-source-tags', { group: 'B', source: 5, tags: '#bass' }))

	await host.until(() => emulator.get('/io/in/B/5/tags').value === '#bass')
	expect(emulator.get('/io/in/B/5/name').value).toBe('Bass DI')
	expect(emulator.get('/io/in/B/5/col').ascii).toBe('6')
	expect(emulator.get('/io/in/B/5/icon').ascii).toBe('12')
})

interface PresetEntry {
	actionId: string
	options: Record<string, unknown>
	children?: { condition: { options: { expression: string } }[]; actions: PresetEntry[] }
}

interface SetupPreset {
	localVariables: { variableName: string; startupValue: string | number }[]
	steps: { down: PresetEntry[] }[]
}

/**
 * Runs a Source Setup preset the way Companion would, for the subset of internal actions it uses: local
 * variables, a while loop on a `<=` expression, `+` and plain numbers in expressions, and variables in text.
 */
async function runPreset(preset: SetupPreset): Promise<void> {
	const locals = new Map(preset.localVariables.map((v) => [v.variableName, v.startupValue]))
	const substitute = (text: string) =>
		text.replace(/\$\(local:(\w+)\)/g, (_m, name: string) => String(locals.get(name)))
	const evaluate = (expression: string): unknown => {
		const text = substitute(expression).trim()
		const compare = /^(\S+)\s*<=\s*(\S+)$/.exec(text)
		if (compare) return Number(compare[1]) <= Number(compare[2])
		const sum = /^(\S+)\s*\+\s*(\S+)$/.exec(text)
		if (sum) return Number(sum[1]) + Number(sum[2])
		if (/^\d+$/.test(text)) return Number(text)
		throw new Error(`Expression not understood: ${text}`)
	}
	const resolve = (value: unknown) => {
		if (typeof value === 'object' && value !== null && 'isExpression' in value) {
			const v = value as { isExpression: boolean; value: unknown }
			return v.isExpression ? evaluate(String(v.value)) : v.value
		}
		return typeof value === 'string' ? substitute(value) : value
	}

	const runAll = async (entries: PresetEntry[]): Promise<void> => {
		for (const entry of entries) {
			if (entry.actionId === 'internal:localVariableSet') {
				locals.set(String(entry.options.name), resolve(entry.options.value) as string | number)
			} else if (entry.actionId === 'internal:logicWhile') {
				let guard = 0
				while (entry.children!.condition.every((c) => evaluate(c.options.expression) === true)) {
					if (++guard > 1000) throw new Error('loop does not end')
					await runAll(entry.children!.actions)
				}
			} else {
				const options = Object.fromEntries(
					Object.entries(entry.options).map(([key, value]) => [key, resolve(value)]),
				) as CompanionOptionValues
				await pressAndWait(host.placeAction(entry.actionId, options))
			}
		}
	}
	await runAll(preset.steps[0].down)
}

function setupPreset(group: string): SetupPreset {
	const [, definitions] = createPresets(host.instance.desk)
	return definitions[`source-setup-${group.toLowerCase()}`] as unknown as SetupPreset
}

it('names AES50 A 1-48 as A1 to A48 from the Source Setup preset', async () => {
	await runPreset(setupPreset('A'))

	await host.until(() => emulator.get('/io/in/A/48/name').value === 'A48')
	for (let n = 1; n <= 48; n++) expect(emulator.get(`/io/in/A/${n}/name`).value).toBe(`A${n}`)
})

it('names the card inputs Dante 1 to Dante 64 from the Source Setup preset', async () => {
	await runPreset(setupPreset('CRD'))

	await host.until(() => emulator.get('/io/in/CRD/64/name').value === 'Dante 64')
	for (let n = 1; n <= 64; n++) expect(emulator.get(`/io/in/CRD/${n}/name`).value).toBe(`Dante ${n}`)
})

it('names only the range the user set on the preset', async () => {
	emulator.edit('/io/in/USB/1/name', 'Keep')
	const preset = setupPreset('USB')
	const set = (name: string, value: string | number) =>
		(preset.localVariables.find((v) => v.variableName === name)!.startupValue = value)
	set('prefix', 'PB ')
	set('first', 3)
	set('last', 4)

	await runPreset(preset)

	await host.until(() => emulator.get('/io/in/USB/4/name').value === 'PB 4')
	expect(emulator.get('/io/in/USB/3/name').value).toBe('PB 3')
	expect(emulator.get('/io/in/USB/1/name').value).toBe('Keep')
	expect(emulator.get('/io/in/USB/5/name').value).toBe('')
})
