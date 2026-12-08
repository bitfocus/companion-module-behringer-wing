import type { CompanionOptionValues, DropdownChoice, JsonValue } from '@companion-module/base'
import type { PlacedFeedback } from '../integration/fake-host.ts'
import type { ConsoleModule } from './console-module.ts'
import { pause, type CaseContext, type ConsoleCase } from './harness.ts'
import { NativeClient } from './native-client.ts'
import type { CaseResult } from './report.ts'
import { assertSandboxed } from './sandbox.ts'
import { text, type OscArg } from './wing-client.ts'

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
	widen(paths: readonly string[]): Promise<void>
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

/** A number goes out as a float in the parameter's units, a string as the text the console parses. */
export type Change = [path: string, value: string | number]
export type Changes = Change[] | ((start: State | undefined) => Change[])

export type ChangeSourceKind = 'osc-client' | 'native'

export interface ChangeSource {
	readonly kind: ChangeSourceKind
	send(changes: readonly Change[]): Promise<void>
}

export function oscClientSource(client: { set(path: string, arg: OscArg): void }): ChangeSource {
	return {
		kind: 'osc-client',
		send: async (changes) => {
			for (const [path, value] of changes) client.set(path, oscArg(value))
		},
	}
}

/**
 * A native-protocol connection, as WING Edit makes changes. `before` runs ahead of each change: a Companion running
 * the module elsewhere renews its own Subscription every 9 s and takes it back, and the change would reach it instead.
 */
export function nativeSource(
	client: { set(path: string, value: string | number): Promise<void> },
	before: () => Promise<void>,
): ChangeSource {
	return {
		kind: 'native',
		send: async (changes) => {
			await before()
			for (const [path, value] of changes) await client.set(path, value)
		},
	}
}

/** The first source whose changes the module hears for the case; undefined when only a person can make them. */
export function sourceFor(c: FeedbackCase, available: readonly ChangeSourceKind[]): ChangeSourceKind | undefined {
	if (c.steps.some((s) => !s.change)) return undefined
	return available.find((kind) => !(c.unheardFrom ?? []).includes(kind))
}

export interface FeedbackStep {
	do: string
	undo: string | ((start: State | undefined) => string)
	/** What the module has seen so far, reduced to what the step changes; undefined until it has seen anything. */
	observe(env: Env): State | undefined
	/** The start the prompts assume. When the console is elsewhere, the runner prompts `prompt` and waits first. */
	ready?: { when: (s: State, env: Env) => boolean; prompt: string }
	/** Module actions pressed after `ready` and before `do`; they must send no set. */
	before?: { action: string; options: CompanionOptionValues }[]
	checks(s: State, env: Env, phase: 'do' | 'undo'): Check[] | Promise<Check[]>
	/** The undo is seen when this holds; by default when the state is back at its start. */
	undone?: (s: State, start: State | undefined, done: State) => boolean
	/** The console answers no get on the path, so the start is unknown and the first event is the change. */
	eventOnly?: boolean
	/** The change as OSC sets: a change source makes them, or a person at the desk in a guided case. */
	change?: { ready?: Changes; do: Changes; undo: Changes }
	/** Log lines the change itself causes, such as the warning while the console is unplugged. */
	expectedLog?: RegExp
	/**
	 * Edits the Emulator test makes on top of `change`, for what the console derives and the Emulator does not, such as
	 * a DCA member's `$mute`; for a step without `change`, the whole change.
	 */
	emulate?: { ready?: Edit[]; do: Edit[]; undo: Edit[] }
	rows?: string[]
}

export interface FeedbackCase {
	name: string
	/** Rows of docs/console-verification.md the case speaks for, as `Feedback | Variant`. */
	rows: string[]
	/** The tier of a case the runner changes by itself; a guided case runs in the guided tier. */
	tier?: 'disruptive' | 'scene'
	/** Change sources whose changes reach the module as no event, so with them a person makes the change at the desk. */
	unheardFrom?: ChangeSourceKind[]
	sandbox?: string[]
	/** Leaves without a value to snapshot, such as transport commands, that the runner's client may set. */
	commands?: string[]
	skip?: string
	precondition?: (env: Env) => Promise<string | undefined>
	/** Sets the runner's client makes before the feedbacks are placed, inside the Sandbox. */
	setup?: (env: Env) => Promise<Change[]>
	/** Sets the runner's client makes after the case, also after a failure, for what the restore cannot put back. */
	cleanup?: Change[]
	feedbacks(env: Env): Promise<Record<string, { id: string; options: CompanionOptionValues }>>
	/** Checks made once, before any step. */
	checks?: (env: Env) => Check[]
	steps: FeedbackStep[]
	/** Values the Emulator test starts from, where its defaults do not fit the case. */
	emulatorStart?: Edit[]
}

export const RUNNER_SOURCES: readonly ChangeSourceKind[] = ['osc-client', 'native']

/** The change source or, for a guided case, the person at the desk; or the Emulator standing in for both. */
export interface Desk {
	/** `changes` are the step's sets, which the Emulator test makes as console-side changes. */
	act(step: FeedbackStep, phase: Phase, prompt: string, changes: readonly Change[]): void
	/** Makes the steps' changes; absent for a guided case. */
	readonly source?: ChangeSource
	/** The runner's OSC client, for the setup and cleanup sets, which the module need not hear. */
	readonly runner: ChangeSource
	emulate?(edits: readonly Edit[]): void
	read(path: string): Promise<string | undefined>
	/** Adds leaves to the snapshot and opens the Sandbox guard for them, for a case that learns them at run time. */
	widen(paths: readonly string[]): Promise<void>
	/** True once the person asked to skip the case; consumes the request. */
	skipRequested(): boolean
}

export function oscArg(value: string | number): OscArg {
	return typeof value === 'number' ? { type: 'f', value } : { type: 's', value }
}

export type Recorder = (result: Omit<CaseResult, 'case' | 'group' | 'tier'>) => void

const SETTLE_MS = 2000
const FIRST_VALUE_MS = 3000
const SOURCE_CHANGE_MS = 10_000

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
class NotSeen extends Error {
	constructor(
		readonly path: string,
		message: string,
	) {
		super(message)
	}
}

export async function runFeedbackCase(c: FeedbackCase, m: ConsoleModule, desk: Desk, record: Recorder): Promise<void> {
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
		widen: async (paths) => desk.widen(paths),
		module: m,
	}
	const reason = await c.precondition?.(env)
	if (reason) {
		record({ outcome: 'skip', note: reason, docRows: c.rows })
		return
	}
	try {
		await runSteps(c, m, desk, record, env, placed)
	} finally {
		if (c.cleanup) await desk.runner.send(c.cleanup)
	}
}

async function runSteps(
	c: FeedbackCase,
	m: ConsoleModule,
	desk: Desk,
	record: Recorder,
	env: Env,
	placed: Map<string, PlacedFeedback>,
): Promise<void> {
	const setup = (await c.setup?.(env)) ?? []
	if (setup.length > 0) {
		await desk.runner.send(setup)
		await m.host.advance(500)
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

	// A person takes as long as they take; a change the source made arrives within moments or not at all.
	const waitFor = async (predicate: () => boolean, step: FeedbackStep, phase: Phase): Promise<void> => {
		let skipped = false
		const bySource = desk.source !== undefined && step.change?.[phase] !== undefined
		await m.host
			.until(
				() => {
					skipped = desk.skipRequested()
					return skipped || predicate()
				},
				{ timeout: bySource ? SOURCE_CHANGE_MS : Number.POSITIVE_INFINITY },
			)
			.catch(() => {
				throw new NotSeen(
					step.do,
					`the module saw no change ${SOURCE_CHANGE_MS / 1000} s after the ${desk.source?.kind} made the ${phase} change`,
				)
			})
		if (skipped) throw new Skipped()
	}

	const perform = async (step: FeedbackStep, phase: Phase, prompt: string, start: State | undefined): Promise<void> => {
		const planned = step.change?.[phase]
		const changes = typeof planned === 'function' ? planned(start) : (planned ?? [])
		if (!desk.source || !planned) {
			desk.act(step, phase, prompt, changes)
			return
		}
		await desk.source.send(changes)
		desk.emulate?.(step.emulate?.[phase] ?? [])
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
				await perform(step, 'ready', ready.prompt, observe())
				await waitFor(
					() => {
						const s = observe()
						return s !== undefined && ready.when(s, env)
					},
					step,
					'ready',
				)
			}
			for (const press of step.before ?? []) await m.press(press.action, press.options)
			const start = observe()
			await perform(step, 'do', step.do, start)
			await waitFor(
				() => {
					const s = observe()
					return s !== undefined && s !== start
				},
				step,
				'do',
			)
			const done = observe() as State
			await verify(await step.checks(done, env, 'do'), rows, step.expectedLog)
			await perform(step, 'undo', typeof step.undo === 'function' ? step.undo(start) : step.undo, start)
			const undone = step.undone ?? ((s: State, from: State | undefined): boolean => s === from)
			await waitFor(
				() => {
					const s = observe()
					return s !== undefined && (step.eventOnly ? s !== done : undone(s, start, done))
				},
				step,
				'undo',
			)
			await verify(await step.checks(observe() as State, env, 'undo'), rows, step.expectedLog)
		}
	} catch (e) {
		if (e instanceof NotSeen) record({ path: e.path, outcome: 'fail', note: e.message, docRows: c.rows })
		else if (e instanceof Skipped) record({ outcome: 'skip', note: 'skipped at the desk', docRows: c.rows })
		else throw e
	}
}

export type Person = Pick<Desk, 'act' | 'skipRequested'>

function consoleDesk(ctx: CaseContext, source: ChangeSource | undefined, person: Person | undefined): Desk {
	return {
		act: (step, phase, prompt, changes) => {
			if (!person) throw new Error(`"${prompt}" needs a person at the desk`)
			person.act(step, phase, prompt, changes)
		},
		source,
		runner: oscClientSource(ctx.client),
		read: async (path) => text(await ctx.client.get(path).catch(() => undefined)),
		widen: async (paths) => ctx.widen(paths),
		skipRequested: () => person?.skipRequested() ?? false,
	}
}

/** The module may set nothing during the case; its changes come from the change source or the person. */
export function consoleCase(c: FeedbackCase, person?: () => Person): ConsoleCase {
	const kind = sourceFor(c, RUNNER_SOURCES)
	const guided = kind === undefined
	return {
		name: c.name,
		tier: guided ? 'guided' : (c.tier ?? 'disruptive'),
		group: guided ? 'guided' : 'feedback',
		skip: c.skip,
		sandbox: c.sandbox,
		commands: c.commands,
		moduleSets: [],
		docRows: c.rows,
		run: async (ctx) => {
			const m = await ctx.startModule()
			const native = kind === 'native' ? await NativeClient.open(ctx.host) : undefined
			try {
				const source = native
					? nativeSource(
							{
								set: async (path, value) => {
									assertSandboxed(path, [oscArg(value)])
									return native.set(path, value)
								},
							},
							async () => {
								m.renewSubscription()
								await pause(150)
							},
						)
					: kind && oscClientSource(ctx.client)
				await runFeedbackCase(c, m, consoleDesk(ctx, source, person?.()), (r) => ctx.record(r))
			} finally {
				native?.close()
			}
		},
	}
}
