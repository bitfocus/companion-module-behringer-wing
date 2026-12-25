import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PassThrough } from 'node:stream'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import { attendedChecks, EMULATOR_SHOW, runAttended, waitShowing } from './attended.ts'
import type { CheckResult, PersonCtx } from './checks.ts'
import { buildPlan } from './plan.ts'
import { askOver, openPromptServer, type PromptServer } from './prompt-server.ts'
import { recordInventory } from './record.ts'
import { runSession, type RunFile } from './session.ts'

const ENV = ['WING_HOST', 'WING_PROTOCOL', 'WING_CONSOLE_RUNS'] as const
const saved = Object.fromEntries(ENV.map((k) => [k, process.env[k]]))

let run: RunFile
let written = ''
let sent: string[] = []
let server: PromptServer

beforeAll(async () => {
	process.env.WING_HOST = 'emulator'
	process.env.WING_PROTOCOL = 'osc'
	process.env.WING_CONSOLE_RUNS = mkdtempSync(join(tmpdir(), 'wing-attended-'))
	const input = new PassThrough()
	const answers = ['', 'y', 'y', 'DELETE SESSION 3 SD1', '']
	server = await openPromptServer(input, (t) => {
		written += t
		if (t.endsWith('> ')) setTimeout(() => input.write(`${answers.shift() ?? ''}\n`), 10)
	})
	const plan = buildPlan(await recordInventory())
	const checks = attendedChecks()
	run = await runSession({
		plan,
		out: { write: (t) => void (written += t) },
		timing: 'off',
		emulatorState: EMULATOR_SHOW,
		attended: {
			lines: checks.length,
			run: async (ctx) => {
				const person: PersonCtx = {
					...ctx,
					prompt: async (todo, checks, confirm) => askOver(server.port, { todo, checks, timeoutMs: 5000, confirm }),
					waitFor: waitShowing(ctx.reporter, 3000),
				}
				const results = await runAttended(person, checks)
				sent = ctx.module.sent.filter((m) => !m.blocked && m.args.length > 0).map((m) => m.address)
				return results
			},
		},
	})
}, 60_000)

afterAll(async () => {
	await server.close()
	for (const k of ENV) {
		if (saved[k] === undefined) delete process.env[k]
		else process.env[k] = saved[k]
	}
})

const outcome = (name: string): CheckResult | undefined => run.results.find((r) => r.id === name)

describe('the attended session against the Emulator', () => {
	test('skips what needs a cable, without a prompt', () => {
		expect(outcome('Connection State follows the cable')?.note).toBe('the Emulator has no network cable to pull')
		expect(written).not.toContain('Pull the network cable')
	})

	test('asks for a show with two scenes and finds it on the console', () => {
		expect(written).toContain('Open a show with at least two scenes')
		expect(outcome('A show with two scenes is open')).toMatchObject({
			outcome: 'pass',
			note: '3 scenes, scene 1 active',
		})
		expect(outcome('Recall Scene by Number')?.note).toMatch(/Emulator recalls no scene/)
	})

	test('saves after y', () => {
		expect(written).toContain('y = yes · anything else = skip')
		expect(sent).toContain('/$ctl/cfg/$savenow')
	})

	test('deletes only what was typed in full, and the deletes come last', () => {
		expect(written).toContain(
			'Type DELETE MARKER 2 SD1 and press Enter to delete marker 2 of the open session on SD card 1',
		)
		expect(written).toContain('type FORMAT SD1 to go ahead')
		expect(outcome('Delete Marker')).toMatchObject({ outcome: 'skip', note: 'not confirmed (skipped)' })
		expect(outcome('Format Card')?.outcome).toBe('skip')
		expect(sent.filter((p) => /delete|format/.test(p))).toEqual(['/cards/wlive/1/$ctl/deletesession'])
		expect(written.lastIndexOf('save the console data')).toBeLessThan(written.indexOf('delete marker 2'))
	})

	test('restores and never records', () => {
		expect(run.restore.ok).toBe(true)
		expect(run.emulator).toBe(true)
	})
})
