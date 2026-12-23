import type { CompanionOptionValues, JsonValue } from '@companion-module/base'
import type { ConsoleModule } from '../console/console-module.ts'
import { NEEDS_ORDER, type Answer, type AttendedCheck, type CheckResult, type Needs, type PersonCtx } from './checks.ts'
import { heldBack, type Plan } from './plan.ts'
import { runClassProof } from './proofs.ts'
import { sleep } from './readback.ts'
import type { Reporter } from './reporter.ts'

const SANDBOX_CHOICE = /^(\/?ch[/:]40|ch40)$/

/** The feedback's defaults, with every dropdown that offers Ch 40 set to it. */
function onSandbox(module: ConsoleModule, feedbackId: string): CompanionOptionValues {
	const definition = module.host.feedbackDefinitions[feedbackId]
	const options: CompanionOptionValues = {}
	if (!definition) return options
	for (const field of definition.options) {
		if (field.type !== 'dropdown' && field.type !== 'multidropdown') continue
		const choice = field.choices.find((c: { id: string | number }) => SANDBOX_CHOICE.test(String(c.id)))
		if (choice) options[field.id] = field.type === 'multidropdown' ? [choice.id] : choice.id
	}
	return options
}

const same = (a: JsonValue | undefined, b: JsonValue | undefined): boolean => JSON.stringify(a) === JSON.stringify(b)

function result(
	check: AttendedCheck,
	ctx: PersonCtx,
	outcome: CheckResult['outcome'],
	note?: string,
	ms?: number,
): CheckResult {
	ctx.reporter.line({
		outcome,
		cells: [check.name],
		tail: [note, ms !== undefined ? `${Math.round(ms)} ms` : ''].filter(Boolean).join('  '),
	})
	return { id: check.name, section: 'attended', protocol: ctx.protocol, outcome, note, ms }
}

const answered = (a: Answer): boolean => a === 'done'

const NOT_DONE: Record<Exclude<Answer, 'done'>, string> = {
	skip: 'skipped at the prompt',
	'skip-group': 'skipped with the rest of the group',
	timeout: 'no answer before the prompt timed out',
}

const notDone = (a: Answer): string => (a === 'done' ? '' : NOT_DONE[a])

const clock = (ms: number): string => {
	const s = Math.floor(ms / 1000)
	return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

const PROGRESS_AFTER_MS = 3000
const PROGRESS_EVERY_MS = 10_000

/** Prints progress from 3 s on: the elapsed time and `seen`, every 10 s and whenever `seen` changes. */
export function waitShowing(reporter: Reporter, defaultTimeoutMs: number): PersonCtx['waitFor'] {
	return async (predicate, timeoutMs = defaultTimeoutMs, seen) => {
		const start = performance.now()
		let shown: { at: number; text: string } | undefined
		for (;;) {
			if (await predicate()) return true
			const elapsed = performance.now() - start
			if (elapsed >= timeoutMs) return false
			if (seen && elapsed >= PROGRESS_AFTER_MS) {
				const now = seen()
				if (!shown || now !== shown.text || elapsed - shown.at >= PROGRESS_EVERY_MS) {
					shown = { at: elapsed, text: now }
					reporter.line({
						outcome: 'info',
						cells: [`waiting ${clock(elapsed)} of ${clock(timeoutMs)} · ${now}`],
						sub: true,
					})
				}
			}
			await sleep(20)
		}
	}
}

const shown = (value: JsonValue | undefined): string => (value === undefined ? 'no value' : JSON.stringify(value))

/** Does one change at the desk, then undoes it, and watches a feedback follow both. */
function watchFeedback(
	name: string,
	needs: Needs,
	setup: string,
	feedbackId: string,
	doIt: [todo: string, checks: string],
	undoIt: [todo: string, checks: string],
): AttendedCheck {
	const check: AttendedCheck = {
		kind: 'attended',
		name,
		needs,
		setup,
		run: async (ctx) => {
			const definition = ctx.module.host.feedbackDefinitions[feedbackId]
			const label = definition ? definition.name : feedbackId
			const placed = ctx.module.host.placeFeedback(feedbackId, onSandbox(ctx.module, feedbackId))
			try {
				await ctx.waitFor(() => placed.value !== undefined, 3000)
				const start = placed.value
				const seen = (): string => `${label} is ${shown(placed.value)}`
				const first = await ctx.prompt(doIt[0], `${doIt[1]} (now ${shown(start)})`)
				if (!answered(first)) return [result(check, ctx, 'skip', notDone(first))]
				const t0 = performance.now()
				if (!(await ctx.waitFor(() => !same(placed.value, start), 30_000, seen))) {
					return [result(check, ctx, 'fail', `${label} stayed ${shown(start)} for 30 s`)]
				}
				const changed = performance.now() - t0
				const changedTo = placed.value
				ctx.reporter.line({ outcome: 'pass', cells: [`${label}: ${shown(start)} → ${shown(changedTo)}`], sub: true })
				const second = await ctx.prompt(undoIt[0], `${undoIt[1]} (now ${shown(changedTo)})`)
				if (!answered(second)) return [result(check, ctx, 'fail', 'not undone at the desk: check the console')]
				const back = await ctx.waitFor(() => same(placed.value, start), 60_000, seen)
				const path = `${shown(start)} → ${shown(changedTo)} → ${shown(placed.value)}`
				return [
					result(
						check,
						ctx,
						back ? 'pass' : 'fail',
						back ? path : `${path}: ${label} did not come back to ${shown(start)} in 60 s`,
						changed,
					),
				]
			} finally {
				placed.remove()
			}
		},
	}
	return check
}

export function attendedChecks(plan: Plan): AttendedCheck[] {
	const checks: AttendedCheck[] = [
		watchFeedback(
			'Connection State follows the cable',
			'cable',
			'The console reachable over its network cable',
			'connection-state',
			['Pull the network cable out of the console, then press Enter', 'the Connection State feedback changes'],
			['Plug the network cable back into the console, then press Enter', 'the Connection State feedback comes back'],
		),
	]
	for (const proof of plan.classes.filter((c) => c.tier === 'consent' && c.path)) {
		const check: AttendedCheck = {
			kind: 'attended',
			name: `${proof.id} ${proof.key} on ${proof.path}`,
			needs: 'consent',
			setup: 'Consent to changes the unattended run holds back',
			run: async (ctx) => {
				const answer = await ctx.prompt(
					`Allow sets on ${proof.path}? ${heldBack(proof.path as string) ?? ''}`,
					'y to allow',
					true,
				)
				if (!answered(answer)) return [result(check, ctx, 'skip', answer)]
				await ctx.remember([proof.path as string])
				ctx.consent(proof.path as string)
				return [await runClassProof(ctx, { ...proof, tier: 'unattended' })]
			},
		}
		checks.push(check)
	}
	return checks
}

/** Works through the groups in `NEEDS_ORDER`; `g` at any prompt skips the rest of the group. */
export async function runAttended(ctx: PersonCtx, checks: readonly AttendedCheck[]): Promise<CheckResult[]> {
	const results: CheckResult[] = []
	for (const needs of NEEDS_ORDER) {
		const group = checks.filter((c) => c.needs === needs)
		if (group.length === 0) continue
		ctx.reporter.section(`Attended · ${needs}: ${group[0].setup}`, group.length)
		let skipped = false
		const groupCtx: PersonCtx = {
			...ctx,
			prompt: async (todo, checks, confirm) => {
				const answer = await ctx.prompt(todo, checks, confirm)
				if (answer === 'skip-group') skipped = true
				return answer
			},
		}
		for (const check of group) {
			if (skipped) {
				results.push(result(check, ctx, 'skip', 'group skipped'))
				continue
			}
			results.push(...(await check.run(groupCtx)))
		}
	}
	return results
}
