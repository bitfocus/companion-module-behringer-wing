import { afterAll, beforeAll, expect, inject, it } from 'vitest'
import type { WingConfig } from '../../src/config.ts'
import { startConsoleModule, type ConsoleModule } from './console-module.ts'
import { guidedScreen, joinGuidedScreen } from './guided-screen.ts'
import { consoleProtocol } from './protocol.ts'
import { appendResult, type CaseResult, type Outcome } from './report.ts'
import { isSet, narrowSandbox, widenSandbox } from './sandbox.ts'
import { extendSnapshot, loadSnapshot, restoreSnapshot, type Snapshot } from './snapshot.ts'
import { numeric, text, WingClient, type OscArg, type Reply } from './wing-client.ts'

/** `scene` recalls scenes, which ends unsaved changes anywhere on the console, so only a run that names it runs it. */
export type Tier = 'safe' | 'disruptive' | 'scene' | 'never' | 'guided'

export interface CaseContext {
	readonly host: string
	readonly client: WingClient
	readonly snapshot: Snapshot
	baseline(path: string): OscArg[] | undefined
	/** A fresh module instance; the harness stops it before it restores the Sandbox. */
	startModule(config?: Partial<WingConfig>): Promise<ConsoleModule>
	/** Adds leaves the case learns at run time to the snapshot and opens the Sandbox guard for them. */
	widen(paths: readonly string[]): Promise<void>
	record(result: Omit<CaseResult, 'case' | 'group' | 'tier'> & { case?: string }): void
}

/** After `run`, the harness stops every module instance and sets the Sandbox back to the snapshot. */
export interface ConsoleCase {
	name: string
	tier: Tier
	group: CaseResult['group']
	skip?: string
	/** Why the case cannot run when `WING_PROTOCOL=native`, such as a check of the module's OSC traffic. */
	oscOnly?: string
	/** Leaves outside the Sandbox nodes that the case changes; they are snapshotted before it runs. */
	sandbox?: readonly string[]
	/** Leaves without a value to snapshot, such as transport commands, that the runner's client may set during the case. */
	commands?: readonly string[]
	/** When given, the only addresses its module instances may set; a guided case lets the module set nothing. */
	moduleSets?: readonly string[]
	/** Rows of docs/console-verification.md a failure of the case itself (a throw, a blocked set) counts against. */
	docRows?: string[]
	run(ctx: CaseContext): Promise<void>
}

export interface Expectation {
	path: string
	/** A number compares with the value in units, a string with the console's text. */
	value: number | string
	tolerance?: number
	/** Tolerance as a share of the value, for log-scaled parameters such as frequencies. */
	relative?: number
}

/** `WING_GUIDED=1` runs the guided cases alone. */
export function selectedTiers(): Tier[] {
	if (process.env.WING_GUIDED === '1') return ['guided']
	return (process.env.WING_TIERS ?? 'safe').split(',').map((t) => t.trim() as Tier)
}

/** Levels at -90 dB and below read as `-oo`. */
export function matches(expected: Expectation, reply: Reply | undefined): boolean {
	if (!reply) return false
	if (typeof expected.value === 'string') return text(reply) === expected.value
	const actual = numeric(reply) ?? Number.parseFloat(text(reply) ?? '')
	if (expected.value <= -90 && text(reply) === '-oo') return true
	const tolerance = Math.max(expected.tolerance ?? 0.05, Math.abs(expected.value) * (expected.relative ?? 0))
	return Math.abs(actual - expected.value) <= tolerance
}

export function describeReply(reply: Reply | undefined): string {
	if (!reply) return '(no answer)'
	const value = numeric(reply)
	return value === undefined || String(value) === text(reply) ? (text(reply) ?? '') : `${text(reply)} (${value})`
}

export async function readBack(
	ctx: CaseContext,
	expectations: readonly Expectation[],
): Promise<{ path: string; expected: string; actual: string; outcome: Outcome }[]> {
	const rows = []
	for (const e of expectations) {
		const reply = await ctx.client.get(e.path).catch(() => undefined)
		rows.push({
			path: e.path,
			expected: String(e.value),
			actual: describeReply(reply),
			outcome: matches(e, reply) ? ('pass' as const) : ('fail' as const),
		})
	}
	return rows
}

const pause = async (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

export { pause }

const REASON_LENGTH = 90

/** One line for the guided screen; the run report has the rest. */
function summary(rows: readonly CaseResult[], restored: boolean): { outcome: Outcome; reason?: string } {
	const failed = rows.find((r) => r.outcome === 'fail')
	if (failed || !restored) {
		const reason = failed
			? [failed.path, failed.expected !== undefined && `want ${failed.expected}, got ${failed.actual}`, failed.note]
					.filter(Boolean)
					.join(': ')
			: 'the Sandbox was not restored'
		return {
			outcome: 'fail',
			reason: reason.length > REASON_LENGTH ? `${reason.slice(0, REASON_LENGTH - 1)}…` : reason,
		}
	}
	const skipped = rows.find((r) => r.outcome === 'skip')
	if (skipped && !rows.some((r) => r.outcome === 'pass')) return { outcome: 'skip', reason: skipped.note }
	return { outcome: 'pass' }
}

/** A case whose restore leaves a path changed stops the rest of the run. */
export function registerCases(cases: readonly ConsoleCase[]): void {
	const tiers = selectedTiers()
	const only = process.env.WING_ONLY
	const protocol = consoleProtocol()
	let client: WingClient
	let snapshot: Snapshot
	let host: string
	let stopRun: string | undefined

	// With the guided screen up, the terminal shows only the screen; the run report keeps every line.
	const say = (line: string): void => {
		if (!guidedScreen()) console.log(line)
	}

	beforeAll(async () => {
		await joinGuidedScreen(inject('guidedScreen'))
		host = inject('wingHost')
		snapshot = loadSnapshot(inject('snapshotFile'))
		client = await WingClient.open(host)
	})
	afterAll(async () => {
		await client?.close()
	})

	const isSelected = (c: ConsoleCase): boolean => tiers.includes(c.tier) && (!only || c.name.includes(only))
	if (!cases.some(isSelected)) it.skip('no case in this file matches WING_TIERS and WING_ONLY', () => {})
	for (const c of cases) {
		const selected = isSelected(c)
		const resultsFile = (): string => inject('resultsFile')
		if (!selected) continue
		const reason = c.skip ?? (protocol === 'native' && c.oscOnly ? `OSC only: ${c.oscOnly}` : undefined)
		if (reason) {
			it(c.name, (t) => {
				appendResult(resultsFile(), { case: c.name, group: c.group, tier: c.tier, outcome: 'skip', note: reason })
				t.skip(reason)
			})
			continue
		}
		it(
			c.name,
			async () => {
				if (stopRun) throw new Error(`Not run: ${stopRun}`)
				say(`\n> ${c.name}`)
				guidedScreen()?.send({ kind: 'case', name: c.name })
				const modules: ConsoleModule[] = []
				const rows: CaseResult[] = []
				const ctx: CaseContext = {
					host,
					client,
					snapshot,
					baseline: (path) => snapshot.leaves.find((l) => l.path === path)?.args,
					startModule: async (config) => {
						const m = await startConsoleModule(host, { config: { protocol, ...config }, allowSets: c.moduleSets })
						modules.push(m)
						return m
					},
					widen: async (paths) => {
						await extendSnapshot(client, snapshot, inject('snapshotFile'), paths)
						widenSandbox(paths)
					},
					record: (r) => {
						rows.push({ case: c.name, group: c.group, tier: c.tier, ...r })
						say(
							`    ${r.outcome.toUpperCase().padEnd(4)} ${[r.path, r.expected && `want ${r.expected}`, r.actual && `got ${r.actual}`, r.note].filter(Boolean).join(' | ')}`,
						)
					},
				}
				let error: Error | undefined
				try {
					if (c.sandbox) {
						await extendSnapshot(client, snapshot, inject('snapshotFile'), c.sandbox)
						widenSandbox(c.sandbox)
					}
					if (c.commands) widenSandbox(c.commands)
					await c.run(ctx)
				} catch (e) {
					error = e instanceof Error ? e : new Error('The case threw a non-Error', { cause: e })
					rows.push({
						case: c.name,
						group: c.group,
						tier: c.tier,
						outcome: 'fail',
						note: `threw: ${error.message}`,
						docRows: c.docRows,
					})
				} finally {
					const firstFail = rows.find((r) => r.outcome === 'fail')
					if (firstFail) {
						const sets = modules.flatMap((m) => m.sent.filter((s) => isSet(s.args)))
						const sent = sets.map((s) => `${s.address} ${s.args.map((a) => `,${a.type} ${String(a.value)}`).join(' ')}`)
						firstFail.note = [firstFail.note, `module sent: ${sent.join('; ') || 'no set'}`].filter(Boolean).join('; ')
					}
					for (const m of modules) {
						const blocked = m.blocked.map((b) => b.address)
						if (blocked.length > 0) {
							rows.push({
								case: c.name,
								group: c.group,
								tier: c.tier,
								outcome: 'fail',
								note: `Sandbox guard blocked sets to ${blocked.join(', ')}`,
								docRows: c.docRows,
							})
						}
						await m.stop().catch(() => undefined)
					}
					narrowSandbox()
					const restore = await restoreSnapshot(client, snapshot, false)
					say(
						restore.ok
							? `    restored (${restore.setsSent} sets)`
							: `    NOT RESTORED: ${restore.unrestored.map((u) => u.path).join(', ')}`,
					)
					if (!restore.ok) {
						stopRun = `${c.name} left ${restore.unrestored.map((u) => u.path).join(', ')} unrestored`
						const last = rows.at(-1)
						if (last) last.unrestored = restore.unrestored.map((u) => `${u.path} (want ${u.expected}, got ${u.actual})`)
					}
					for (const r of rows) appendResult(resultsFile(), r)
					guidedScreen()?.send({ kind: 'done', name: c.name, ...summary(rows, restore.ok) })
				}
				if (error) throw error
				if (stopRun) throw new Error(stopRun)
				expect(
					rows
						.filter((r) => r.outcome === 'fail')
						.map((r) => `${r.path ?? ''} ${r.note ?? ''} want ${r.expected} got ${r.actual}`),
				).toEqual([])
			},
			c.tier === 'guided' ? 0 : undefined,
		)
	}
}
