import { writeFileSync } from 'node:fs'
import { inject, test } from 'vitest'
import { WingModel } from '../../src/models/types.ts'
import { attendedChecks, EMULATOR_SHOW, runAttended, waitShowing } from './attended.ts'
import type { PersonCtx } from './checks.ts'
import { plansPerModel } from './models.ts'
import { buildPlan } from './plan.ts'
import { askOver } from './prompt-server.ts'
import { recordInventory } from './record.ts'
import { readLedger, readRuns, recordRun, renderTable, TABLE_FILE } from './results.ts'
import { runSession } from './session.ts'

const PROMPT_TIMEOUT_MS = Number(process.env.WING_PROMPT_TIMEOUT_MS ?? 120_000)

test('attended console run', async () => {
	// A person repeats every physical step per protocol, so one protocol unless asked for both.
	process.env.WING_PROTOCOL ??= 'osc'
	const plan = buildPlan(await recordInventory(WingModel.Compact))
	const checks = attendedChecks()
	const out = { write: (t: string) => void process.stdout.write(t) }
	const port = inject('promptPort')
	const run = await runSession({
		plan,
		out,
		tty: process.stdout.isTTY,
		timing: 'off',
		emulatorState: EMULATOR_SHOW,
		attended: {
			lines: checks.length,
			run: async (ctx) => {
				const person: PersonCtx = {
					...ctx,
					prompt: async (todo, checks, confirm) =>
						askOver(port, { todo, checks, timeoutMs: PROMPT_TIMEOUT_MS, confirm }),
					waitFor: waitShowing(ctx.reporter, 30_000),
				}
				return runAttended(person, checks)
			},
		},
	})
	if (recordRun(run, plan, out).length > 0) {
		writeFileSync(TABLE_FILE, renderTable({ plans: await plansPerModel(), ledger: readLedger(), runs: readRuns() }))
		out.write(`  table: ${TABLE_FILE} updated; review the diff before committing it\n`)
	}
})
