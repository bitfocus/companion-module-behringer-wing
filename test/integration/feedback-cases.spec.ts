import type { MetaArgument } from 'osc'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { startEmulator, type Emulator } from 'behringer-wing-emulator'
import { connectClient, type TestClient } from 'behringer-wing-emulator/client'
import { startConsoleModule, type ConsoleModule } from '../console/console-module.ts'
import { feedbackCases } from '../console/feedback-cases.ts'
import {
	nativeSource,
	oscClientSource,
	RUNNER_SOURCES,
	runFeedbackCase,
	sourceFor,
	type ChangeSource,
	type Desk,
	type Edit,
	type FeedbackCase,
} from '../console/feedback-run.ts'
import { NativeClient } from '../console/native-client.ts'
import type { CaseResult } from '../console/report.ts'
import { useIntegrationTimers } from './fake-host.ts'

let emulator: Emulator
let other: TestClient

beforeEach(async () => {
	useIntegrationTimers()
	emulator = await startEmulator()
	other = await connectClient(emulator.port)
})

afterEach(async () => {
	await other.close()
	await emulator.stop()
	vi.useRealTimers()
})

function apply(edits: readonly Edit[]): void {
	for (const edit of edits) {
		if (Array.isArray(edit)) emulator.edit(...edit)
		else emulator.silence(edit.silence)
	}
}

const oscClient = (): ChangeSource => oscClientSource({ set: (path, arg) => other.send(path, arg as MetaArgument) })

async function sourceAt(c: FeedbackCase, m: ConsoleModule): Promise<{ source?: ChangeSource; close: () => void }> {
	const kind = sourceFor(c, RUNNER_SOURCES)
	if (kind !== 'native') return { source: kind && oscClient(), close: () => undefined }
	const native = await NativeClient.open('127.0.0.1', emulator.nativePort)
	const before = async (): Promise<void> => {
		m.renewSubscription()
		await m.host.advance(150)
	}
	return { source: nativeSource(native, before), close: () => native.close() }
}

// The change source's sets reach the Emulator, and the Emulator makes each change a prompt asks a person for.
const emulatorDesk = (source: ChangeSource | undefined): Desk => ({
	act: (step, phase, _prompt, changes) => {
		const edits = step.emulate?.[phase]
		if (changes.length === 0 && !edits) throw new Error(`The Emulator cannot stand in for "${step.do}" (${phase})`)
		apply([...changes.map(([path, value]): Edit => [path, String(value)]), ...(edits ?? [])])
	},
	source,
	runner: oscClient(),
	emulate: apply,
	read: async (path) => {
		try {
			return emulator.get(path).ascii
		} catch {
			return undefined
		}
	},
	widen: async () => {},
	skipRequested: () => false,
})

const EMULATOR_LACKS: Record<string, string> = {
	'Processing On: phantom power on the source of Channel 40': 'the Emulator has no /ch/N/in/set/$vph',
	'Fader Level: Monitor 1 level': 'the Emulator has no /cfg/mon/N/lvl',
	'Active Scene: recall another scene and back': 'the Emulator has no scene library',
}

// Faults the guided flow finds on the Emulator; each is open until the console run confirms or clears it.
const EMULATOR_FINDS: Record<string, RegExp> = {
	// A pushed sof event is the strip index + 1 as an int, which the sof_mode variables subtract and the feedback does not.
	'SOF Active: Sends on Fader for Channel 40': /^feedback sof-active /,
}

for (const c of feedbackCases()) {
	const lacks = EMULATOR_LACKS[c.name]
	it.skipIf(lacks !== undefined)(`${c.name}${lacks ? ` (${lacks})` : ''}`, async () => {
		apply(c.emulatorStart ?? [])
		const m = await startConsoleModule('127.0.0.1', { consolePort: emulator.port, allowSets: [] })
		const results: Omit<CaseResult, 'case' | 'group' | 'tier'>[] = []
		const { source, close } = await sourceAt(c, m)
		try {
			await runFeedbackCase(c, m, emulatorDesk(source), (r) => results.push(r))
		} finally {
			close()
			await m.stop()
		}
		expect(m.blocked.map((b) => b.address)).toEqual([])
		const finds = EMULATOR_FINDS[c.name]
		const failed = results.filter((r) => r.outcome === 'fail' || r.outcome === 'skip')
		if (finds) {
			expect(failed.length).toBeGreaterThan(0)
			expect(failed.filter((r) => !finds.test(r.path ?? ''))).toEqual([])
		} else {
			expect(failed).toEqual([])
		}
		expect(results.some((r) => r.outcome === 'pass')).toBe(true)
	})
}
