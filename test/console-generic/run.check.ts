import { test } from 'vitest'
import { WingModel } from '../../src/models/types.ts'
import { recordInventory } from './record.ts'
import { buildPlan } from './plan.ts'
import { runSession } from './session.ts'
import { recordRun } from './results.ts'

test('unattended console run', async () => {
	const plan = buildPlan(await recordInventory(WingModel.Compact))
	const timing = (process.env.WING_TIMING ?? 'full') as 'full' | 'quick' | 'off'
	const out = { write: (t: string) => void process.stdout.write(t) }
	const run = await runSession({ plan, out, tty: process.stdout.isTTY, timing }).catch((error: unknown) => {
		out.write(`\nRun stopped: ${error instanceof Error ? error.message : String(error)}\n`)
		process.exitCode = 1
		return undefined
	})
	if (!run) return
	recordRun(run, plan, out)
	if (run.results.some((r) => r.outcome === 'fail')) process.exitCode = 1
})
