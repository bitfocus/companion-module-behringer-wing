import type { CompanionOptionValues, DropdownChoice, JsonValue } from '@companion-module/base'
import type { PlacedFeedback } from '../integration/fake-host.ts'
import type { ConsoleModule } from './console-module.ts'
import type { CaseResult } from './report.ts'
import type { OscArg } from './wing-client.ts'

export type State = boolean | number | string

export interface Reading {
	text: string
	/** NaN for a value that is not a number; `-oo` reads as -144. */
	num: number
}

export type Phase = 'ready' | 'do' | 'undo'

export interface Env {
	/** A get through the runner's own client, or the Emulator's value; undefined without an answer. */
	read(path: string): Promise<string | undefined>
	reading(path: string): Reading | undefined
	variable(name: string): unknown
	feedback(key: string): JsonValue | undefined
	/** Waits up to 3 s for the module to fill the dropdown, for choices the console provides, such as scenes. */
	choices(feedbackId: string, optionId: string): Promise<DropdownChoice[]>
	readonly module: ConsoleModule
}

export type Check =
	| { feedback: string; want: JsonValue; row?: string }
	| { variable: string; want: string | number | ((value: unknown) => boolean); describe?: string; row?: string }
	/** The feedback turns on and off within two beats of the FX time the module received on `timePath`. */
	| { flashes: string; timePath: string; row?: string }
	| { label: string; expected: string; actual: () => string; ok: () => boolean; row?: string }
	| { info: string; value: string }

export type Edit = [path: string, ascii: string] | { silence: boolean }

export interface GuidedStep {
	do: string
	undo: string | ((start: State | undefined) => string)
	/** What the module has seen so far, reduced to what the step changes; undefined until it has seen anything. */
	observe(env: Env): State | undefined
	/** The start the prompts assume. When the console is elsewhere, the runner prompts `prompt` and waits first. */
	ready?: { when: (s: State, env: Env) => boolean; prompt: string }
	/** Module actions pressed after `ready` and before `do`; they must send no set. */
	before?: { action: string; options: CompanionOptionValues }[]
	checks(s: State, env: Env, phase: 'do' | 'undo'): Check[]
	/** The undo is seen when this holds; by default when the state is back at its start. */
	undone?: (s: State, start: State | undefined, done: State) => boolean
	/** The console answers no get on the path, so the start is unknown and the first event is the change. */
	eventOnly?: boolean
	/** The runner's own OSC client makes the change instead of a person. */
	byRunner?: { do: [string, OscArg]; undo: [string, OscArg] }
	/** Log lines the change itself causes, such as the warning while the console is unplugged. */
	expectedLog?: RegExp
	/** Console-side changes that stand in for the person in the Emulator test; absent where the Emulator lacks the path. */
	emulate?: { ready?: Edit[]; do: Edit[]; undo: Edit[] }
	rows?: string[]
}

export interface GuidedCase {
	name: string
	/** Rows of docs/console-verification.md the case speaks for, as `Feedback | Variant`. */
	rows: string[]
	sandbox?: string[]
	skip?: string
	precondition?: (env: Env) => Promise<string | undefined>
	feedbacks(env: Env): Promise<Record<string, { id: string; options: CompanionOptionValues }>>
	/** Checks made once, before any step. */
	checks?: (env: Env) => Check[]
	steps: GuidedStep[]
	/** Values the Emulator test starts from, where its defaults do not fit the case. */
	emulatorStart?: Edit[]
}

/** The person at the desk, or the Emulator standing in for them. */
export interface Desk {
	act(step: GuidedStep, phase: Phase, prompt: string): void
	read(path: string): Promise<string | undefined>
	set(path: string, arg: OscArg): void
	/** True once the person asked to skip the case; consumes the request. */
	skipRequested(): boolean
}

export type Recorder = (result: Omit<CaseResult, 'case' | 'group' | 'tier'>) => void

const SETTLE_MS = 2000
const FIRST_VALUE_MS = 3000

export function reading(args: OscArg[] | undefined): Reading | undefined {
	if (!args || args.length === 0) return undefined
	const text = String(args[0].value)
	const third = args[2]?.value
	if (typeof third === 'number') return { text, num: third }
	if (typeof args[0].value === 'number') return { text, num: args[0].value }
	return { text, num: text === '-oo' ? -144 : Number.parseFloat(text) }
}

export const received =
	<S extends State>(path: string, state: (r: Reading) => S) =>
	(env: Env): S | undefined => {
		const r = env.reading(path)
		return r && state(r)
	}

const asText = (value: unknown): string =>
	typeof value === 'object' && value !== null ? JSON.stringify(value) : String(value)

export function feedbackChoices(m: ConsoleModule, feedbackId: string, optionId: string): DropdownChoice[] {
	const definition = m.host.feedbackDefinitions[feedbackId]
	const option = definition ? definition.options.find((o) => o.id === optionId) : undefined
	return option && 'choices' in option ? option.choices : []
}

class Skipped extends Error {}

export async function runGuidedCase(c: GuidedCase, m: ConsoleModule, desk: Desk, record: Recorder): Promise<void> {
	const placed = new Map<string, PlacedFeedback>()
	const env: Env = {
		read: async (p) => desk.read(p),
		reading: (p) => reading(m.received(p)),
		variable: (n) => m.host.variables[n],
		feedback: (key) => placed.get(key)?.value,
		choices: async (feedbackId, optionId) => {
			const filled = (): boolean => feedbackChoices(m, feedbackId, optionId).length > 0
			await m.host.until(filled, { timeout: FIRST_VALUE_MS }).catch(() => undefined)
			return feedbackChoices(m, feedbackId, optionId)
		},
		module: m,
	}
	const reason = await c.precondition?.(env)
	if (reason) {
		record({ outcome: 'skip', note: reason, docRows: c.rows })
		return
	}
	for (const [key, fb] of Object.entries(await c.feedbacks(env)))
		placed.set(key, m.host.placeFeedback(fb.id, fb.options))
	await m.host.advance(300)
	let problemsSeen = 0

	const evaluate = (check: Check): { ok: boolean; expected: string; actual: string; path: string } | undefined => {
		if ('feedback' in check) {
			const fb = placed.get(check.feedback)
			if (!fb) throw new Error(`The case places no feedback ${check.feedback}`)
			const actual = fb.error
				? `error: ${fb.error instanceof Error ? fb.error.message : JSON.stringify(fb.error)}`
				: JSON.stringify(fb.value)
			const path = `feedback ${fb.feedbackId} ${JSON.stringify(fb.options)}`
			return { ok: fb.value === check.want, expected: JSON.stringify(check.want), actual, path }
		}
		if ('variable' in check) {
			const value = m.host.variables[check.variable]
			const ok = typeof check.want === 'function' ? check.want(value) : asText(value) === String(check.want)
			const expected = typeof check.want === 'function' ? (check.describe ?? 'a match') : String(check.want)
			return { ok, expected, actual: JSON.stringify(value), path: `variable ${check.variable}` }
		}
		if ('label' in check) return { ok: check.ok(), expected: check.expected, actual: check.actual(), path: check.label }
		return undefined
	}

	const verify = async (checks: Check[], defaultRows: string[], expectedLog?: RegExp): Promise<void> => {
		const rowsOf = (check: Check): string[] => ('row' in check && check.row ? [check.row] : defaultRows)
		// Feedbacks and variables follow the received value a moment later, and some changes arrive as two events.
		await m.host
			.until(() => checks.every((check) => evaluate(check)?.ok ?? true), { timeout: SETTLE_MS })
			.catch(() => undefined)
		for (const check of checks) {
			if ('info' in check) {
				record({ path: check.info, actual: check.value, outcome: 'info', docRows: defaultRows })
			} else if ('flashes' in check) {
				const fb = placed.get(check.flashes)
				const period = env.reading(check.timePath)?.num ?? Number.NaN
				const seen = new Set<unknown>()
				if (fb && period > 0) {
					for (let t = 0; t < 2 * period + 200; t += 20) {
						seen.add(fb.value)
						await m.host.advance(20)
					}
				}
				record({
					path: `feedback ${fb?.feedbackId ?? check.flashes} over two beats of ${period} ms`,
					expected: 'true and false',
					actual: [...seen].map((v) => JSON.stringify(v)).join(' and ') || '(no beat)',
					outcome: seen.has(true) && seen.has(false) ? 'pass' : 'fail',
					docRows: rowsOf(check),
				})
			} else {
				const result = evaluate(check)
				if (result) {
					const { ok, ...rest } = result
					record({ ...rest, outcome: ok ? 'pass' : 'fail', docRows: rowsOf(check) })
				}
			}
		}
		const fresh = m.problems().slice(problemsSeen)
		problemsSeen += fresh.length
		const problems = fresh.filter((p) => !expectedLog?.test(p))
		record({
			path: 'module log',
			expected: 'no warning',
			actual: problems.join(' / ') || 'clean',
			outcome: problems.length === 0 ? 'pass' : 'fail',
			docRows: defaultRows,
		})
	}

	const waitFor = async (predicate: () => boolean): Promise<void> => {
		let skipped = false
		await m.host.until(
			() => {
				skipped = desk.skipRequested()
				return skipped || predicate()
			},
			{ timeout: Number.POSITIVE_INFINITY },
		)
		if (skipped) throw new Skipped()
	}

	const perform = (step: GuidedStep, phase: Phase, prompt: string): void => {
		if (step.byRunner && phase !== 'ready') desk.set(...step.byRunner[phase])
		else desk.act(step, phase, prompt)
	}

	try {
		if (c.checks) await verify(c.checks(env), c.rows)
		for (const step of c.steps) {
			const rows = step.rows ?? c.rows
			const observe = (): State | undefined => step.observe(env)
			if (!step.eventOnly) {
				await m.host.until(() => observe() !== undefined, { timeout: FIRST_VALUE_MS }).catch(() => undefined)
				if (observe() === undefined) {
					record({ path: step.do, outcome: 'fail', note: 'the module got no value to start from', docRows: rows })
					continue
				}
			}
			const ready = step.ready
			if (ready && !ready.when(observe() as State, env)) {
				perform(step, 'ready', ready.prompt)
				await waitFor(() => {
					const s = observe()
					return s !== undefined && ready.when(s, env)
				})
			}
			for (const press of step.before ?? []) await m.press(press.action, press.options)
			const start = observe()
			perform(step, 'do', step.do)
			await waitFor(() => {
				const s = observe()
				return s !== undefined && s !== start
			})
			const done = observe() as State
			await verify(step.checks(done, env, 'do'), rows, step.expectedLog)
			perform(step, 'undo', typeof step.undo === 'function' ? step.undo(start) : step.undo)
			const undone = step.undone ?? ((s: State, from: State | undefined): boolean => s === from)
			await waitFor(() => {
				const s = observe()
				return s !== undefined && (step.eventOnly ? s !== done : undone(s, start, done))
			})
			await verify(step.checks(observe() as State, env, 'undo'), rows, step.expectedLog)
		}
	} catch (e) {
		if (!(e instanceof Skipped)) throw e
		record({ outcome: 'skip', note: 'skipped at the desk', docRows: c.rows })
	}
}
