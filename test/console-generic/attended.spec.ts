import { PassThrough } from 'node:stream'
import { describe, expect, test } from 'vitest'
import type { AttendedCheck, Answer, AutoCtx, PersonCtx } from './checks.ts'
import { attendedChecks, runAttended, waitShowing } from './attended.ts'
import { askOver, openPromptServer } from './prompt-server.ts'
import { createReporter } from './reporter.ts'
import { unattendedChecks } from './session.ts'
import type { Plan } from './plan.ts'

function scripted(answers: Answer[]): { ctx: PersonCtx; asked: string[] } {
	const asked: string[] = []
	const ctx = {
		protocol: 'osc',
		reporter: createReporter({ write: () => {} }, 10),
		prompt: async (todo: string) => {
			asked.push(todo)
			return answers.shift() ?? 'timeout'
		},
		waitFor: async () => true,
	} as unknown as PersonCtx
	return { ctx, asked }
}

function check(name: string, needs: AttendedCheck['needs'], prompts = 1): AttendedCheck {
	return {
		kind: 'attended',
		name,
		needs,
		setup: needs,
		run: async (ctx) => {
			for (let i = 0; i < prompts; i++) {
				const answer = await ctx.prompt(`${name} ${i}`, 'x')
				if (answer !== 'done')
					return [{ id: name, section: 'attended', protocol: 'osc', outcome: 'skip', note: answer }]
			}
			return [{ id: name, section: 'attended', protocol: 'osc', outcome: 'pass' }]
		},
	}
}

describe('the attended session', () => {
	test('groups by setup, so each physical step happens once', async () => {
		const { ctx, asked } = scripted(['done', 'done', 'done'])
		await runAttended(ctx, [check('consent', 'consent'), check('cable', 'cable'), check('desk', 'desk')])
		expect(asked).toEqual(['cable 0', 'desk 0', 'consent 0'])
	})

	test('s skips one check, g the rest of its group, and a timeout counts as a skip', async () => {
		const { ctx } = scripted(['timeout', 'skip', 'skip-group'])
		const results = await runAttended(ctx, [
			check('a', 'desk'),
			check('b', 'desk'),
			check('c', 'desk'),
			check('d', 'cable'),
		])
		expect(results.map((r) => [r.id, r.outcome, r.note])).toEqual([
			['d', 'skip', 'timeout'],
			['a', 'skip', 'skip'],
			['b', 'skip', 'skip-group'],
			['c', 'skip', 'group skipped'],
		])
	})

	test('the prompt server reads the answer from its input and times out without one', async () => {
		const input = new PassThrough()
		let written = ''
		const server = await openPromptServer(input, (t) => (written += t))
		const answer = askOver(server.port, { todo: 'Pull the cable', checks: 'the feedback', timeoutMs: 5000 })
		await new Promise((r) => setTimeout(r, 50))
		input.write('g\n')
		expect(await answer).toBe('skip-group')
		expect(await askOver(server.port, { todo: 'Plug it in', checks: 'Ok', timeoutMs: 50 })).toBe('timeout')
		expect(written).toContain('  → Pull the cable\n    checks: the feedback\n')
		await server.close()
	})

	test('a consent prompt grants only on an explicit yes', async () => {
		const input = new PassThrough()
		const server = await openPromptServer(input, () => {})
		const ask = async (line: string): Promise<string> => {
			const answer = askOver(server.port, { todo: 'Allow?', checks: 'y', timeoutMs: 5000, confirm: true })
			await new Promise((r) => setTimeout(r, 50))
			input.write(`${line}\n`)
			return answer
		}
		expect(await ask('')).toBe('skip')
		expect(await ask('n')).toBe('skip')
		expect(await ask('g')).toBe('skip')
		expect(await ask('y')).toBe('done')
		expect(await ask('YES')).toBe('done')
		await server.close()
	})

	test('the unattended checks get no way to prompt', () => {
		const plan = { classes: [], feedbackClasses: [] } as unknown as Plan
		for (const c of unattendedChecks(plan)) expect(c.kind).toBe('unattended')
		const auto: Record<keyof AutoCtx, true> = {
			protocol: true,
			emulator: true,
			plan: true,
			module: true,
			client: true,
			native: true,
			reporter: true,
			allow: true,
			remember: true,
			quarantined: true,
		}
		expect(Object.keys(auto)).not.toContain('prompt')
	})
})

describe('a wait in the attended session', () => {
	test('shows the elapsed time and what it has seen, once a few seconds have passed', async () => {
		let written = ''
		const waitFor = waitShowing(createReporter({ write: (t) => void (written += t) }, 1), 1000)
		let seen = 'off'
		setTimeout(() => (seen = 'on'), 3300)
		expect(
			await waitFor(
				() => false,
				3600,
				() => `Signal Present is ${seen}`,
			),
		).toBe(false)
		expect(written).toMatch(
			/waiting 0:03 of 0:03 · Signal Present is off\n.*waiting 0:03 of 0:03 · Signal Present is on\n$/s,
		)
		expect(
			await waitFor(
				() => true,
				3600,
				() => 'never shown',
			),
		).toBe(true)
		expect(written).not.toContain('never shown')
	}, 10_000)
})

test('the cable step says what to do and what it checks, and ends with the values it saw', async () => {
	let written = ''
	const asked: string[] = []
	const feedback = { value: true as boolean, remove: () => {} }
	const ctx = {
		protocol: 'osc',
		emulator: false,
		reporter: createReporter({ write: (t: string) => void (written += t) }, 10),
		module: {
			host: {
				feedbackDefinitions: { 'connection-state': { name: 'Connection State', options: [] } },
				placeFeedback: () => feedback,
			},
		},
		prompt: async (todo: string, checks: string) => {
			asked.push(`${todo} | ${checks}`)
			feedback.value = !feedback.value
			return 'done'
		},
		waitFor: waitShowing(createReporter({ write: () => {} }, 1), 1000),
	} as unknown as PersonCtx
	const plan = { classes: [], feedbackClasses: [] } as unknown as Plan
	const results = await runAttended(
		ctx,
		attendedChecks(plan).filter((c) => c.needs === 'cable'),
	)
	expect(asked).toEqual([
		'Pull the network cable out of the console, then press Enter | the Connection State feedback changes (now true)',
		'Plug the network cable back into the console, then press Enter | the Connection State feedback comes back (now false)',
	])
	expect(results[0].outcome).toBe('pass')
	expect(written).toMatch(/✓ Connection State: true → false\n/)
	expect(written).toMatch(/✓ Connection State follows the cable {2}true → false → true {2}\d+ ms\n/)
})
