import { inject, test } from 'vitest'
import { WingModel } from '../../src/models/types.ts'
import { attendedChecks, runAttended, waitShowing } from './attended.ts'
import type { PersonCtx } from './checks.ts'
import { buildPlan } from './plan.ts'
import { askOver } from './prompt-server.ts'
import { recordInventory } from './record.ts'
import { runSession } from './session.ts'

const PROMPT_TIMEOUT_MS = Number(process.env.WING_PROMPT_TIMEOUT_MS ?? 120_000)

test('attended console run', async () => {
	// A person repeats every physical step per protocol, so one protocol unless asked for both.
	process.env.WING_PROTOCOL ??= 'osc'
	const plan = buildPlan(await recordInventory(WingModel.Compact))
	const checks = attendedChecks(plan)
	const out = { write: (t: string) => void process.stdout.write(t) }
	const port = inject('promptPort')
	await runSession({
		plan,
		out,
		tty: process.stdout.isTTY,
		timing: 'off',
		attended: {
			lines: checks.length,
			run: async (ctx, consent) => {
				const person: PersonCtx = {
					...ctx,
					consent,
					prompt: async (todo, checks, confirm) =>
						askOver(port, { todo, checks, timeoutMs: PROMPT_TIMEOUT_MS, confirm }),
					waitFor: waitShowing(ctx.reporter, 30_000),
				}
				return runAttended(person, checks)
			},
		},
	})
})
