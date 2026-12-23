import { test } from 'vitest'
import { WingModel } from '../../src/models/types.ts'
import { recordInventory } from './record.ts'
import { buildPlan } from './plan.ts'
import { runSession } from './session.ts'
import { writeFileSync } from 'node:fs'
import { plansPerModel } from './models.ts'
import { readLedger, readRuns, recordRun, renderTable, TABLE_FILE } from './results.ts'

test('unattended console run', async () => {
	const plan = buildPlan(await recordInventory(WingModel.Compact))
	const timing = (process.env.WING_TIMING ?? 'full') as 'full' | 'quick' | 'off'
	const out = { write: (t: string) => void process.stdout.write(t) }
	const run = await runSession({ plan, out, tty: process.stdout.isTTY, timing }).catch((error: unknown) => {
		out.write(`\nRun stopped: ${error instanceof Error ? error.message : String(error)}\n`)
		throw error
	})
	if (recordRun(run, plan, out).length > 0) {
		writeFileSync(TABLE_FILE, renderTable({ plans: await plansPerModel(), ledger: readLedger(), runs: readRuns() }))
		out.write(`  table: ${TABLE_FILE} updated; review the diff before committing it\n`)
	}
	const failed = run.results.filter((r) => r.outcome === 'fail').length
	if (failed > 0) throw new Error(`${failed} checks failed`)
})
