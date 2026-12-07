import type { MetaArgument } from 'osc'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { startEmulator, type Emulator } from 'behringer-wing-emulator'
import { connectClient, type TestClient } from 'behringer-wing-emulator/client'
import { startConsoleModule } from '../console/console-module.ts'
import { guidedCases } from '../console/guided-cases.ts'
import { runGuidedCase, type Desk, type Edit } from '../console/guided.ts'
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

// The Emulator makes each change the prompt asks for, so the whole guided flow runs without a person.
const emulatorDesk: Desk = {
	act: (step, phase) => {
		const edits = step.emulate?.[phase]
		if (!edits) throw new Error(`The Emulator cannot stand in for "${step.do}" (${phase})`)
		apply(edits)
	},
	read: async (path) => {
		try {
			return emulator.get(path).ascii
		} catch {
			return undefined
		}
	},
	set: (path, arg) => other.send(path, arg as MetaArgument),
	skipRequested: () => false,
}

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

for (const c of guidedCases()) {
	const lacks = EMULATOR_LACKS[c.name]
	it.skipIf(lacks !== undefined)(`guided: ${c.name}${lacks ? ` (${lacks})` : ''}`, async () => {
		apply(c.emulatorStart ?? [])
		const m = await startConsoleModule('127.0.0.1', { consolePort: emulator.port, allowSets: [] })
		const results: Omit<CaseResult, 'case' | 'group' | 'tier'>[] = []
		try {
			await runGuidedCase(c, m, emulatorDesk, (r) => results.push(r))
		} finally {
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
