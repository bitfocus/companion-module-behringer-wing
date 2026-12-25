import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { openSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { InstanceStatus } from '@companion-module/base'
import type { Protocol } from '../../src/config.ts'
import type { ConsoleModule } from '../console/console-module.ts'
import { NativeClient } from '../console/native-client.ts'
import { readIdentity, runDirectory, type Identity } from '../console/snapshot.ts'
import { WingClient, text } from '../console/wing-client.ts'
import type { StartupState } from '../../emulator/src/index.ts'
import type { AutoCtx, CheckResult, UnattendedCheck } from './checks.ts'
import { modelFor } from './classify.ts'
import { effectOf } from './effects.ts'
import { guardRunner } from './guard.ts'
import { startModule as startFakeModule } from './module.ts'
import { coverage, manifest, type Plan } from './plan.ts'
import { classProofs, feedbackProofs, sweep } from './proofs.ts'
import { actionPresses } from './presses.ts'
import { LOGIC_CASES, moduleLogic } from './logic.ts'
import { DRIVEN_CASES, DRIVEN_PATHS, drivenFeedbacks } from './driven.ts'
import { getOnce, pollUntil, sleep, until } from './readback.ts'
import { createReporter, ms, rule, type Out, type Reporter } from './reporter.ts'
import { restoreLocal } from './restore.ts'
import {
	clearUnrestored,
	covers,
	extendSnapshot,
	markUnrestored,
	saveSnapshot,
	takeSnapshot,
	unrestoredSnapshot,
	type Snapshot,
} from './snapshot.ts'
import { combination, describeCombination, openTarget, protocols, type Combination, type Target } from './target.ts'
import {
	appendHistory,
	FADER,
	METRICS,
	MUTE,
	readHistory,
	stats,
	timingSamplers,
	warnings,
	type TimingRecord,
} from './timing.ts'

export const REQUIRED_MODEL = 'wing-compact'
export const EMULATOR_NAME = 'WING-EMU'

export interface RunFile {
	id: string
	date: string
	protocols: Protocol[]
	combination: Combination
	attended: boolean
	emulator: boolean
	results: CheckResult[]
	timings: TimingRecord[]
	durationMs: Record<string, number>
	restore: { ok: boolean; quarantined: string[] }
}

export interface SessionOptions {
	plan: Plan
	out: Out
	tty?: boolean
	/** `quick` skips the module restarts and takes fewer samples. */
	timing?: 'full' | 'quick' | 'off'
	/** Set by the attended session: runs in place of the unattended checks, with no timing. */
	attended?: { lines: number; run: (ctx: AutoCtx) => Promise<CheckResult[]> }
	/** Laid over the Emulator's start values, for a run against the Emulator. */
	emulatorState?: StartupState
}

const SUBSCRIPTION_PROBE = '/ch/40/led'

const fmt = (v: number): string => (v < 10 ? v.toFixed(1) : String(Math.round(v)))

/** Every path a check of the unattended run may set, for the snapshot; their strips and model blocks come with them. */
export function setPaths(plan: Plan): string[] {
	const representatives = (c: { path?: string; alternatives: { path: string }[] }): string[] => [
		...(c.path ? [c.path] : []),
		...c.alternatives.map((a) => a.path),
	]
	const paths = [
		...plan.classes.filter((c) => c.tier === 'unattended').flatMap(representatives),
		...plan.feedbackClasses.flatMap(representatives),
		...plan.direct.flatMap((d) => d.paths),
		...LOGIC_CASES.flatMap((c) => [c.path, ...(c.allow ?? []), ...(c.prepares ?? [])]),
		...DRIVEN_PATHS,
		FADER,
		MUTE,
		SUBSCRIPTION_PROBE,
	]
	return [...new Set([...paths, ...paths.flatMap((p) => modelFor(p)?.leaf ?? [])])]
}

export function unattendedChecks(plan: Plan): UnattendedCheck[] {
	return [
		sweep,
		classProofs(plan.classes),
		actionPresses,
		feedbackProofs(plan.feedbackClasses),
		moduleLogic,
		drivenFeedbacks,
	]
}

function blockedSets(module: ConsoleModule, reporter: Reporter, protocol: Protocol): CheckResult[] {
	if (module.blocked.length === 0) return []
	const blocked = [...new Set(module.blocked.map((b) => b.address))]
	reporter.line({ outcome: 'fail', cells: ['blocked sets'], tail: blocked.slice(0, 3).join(', ') })
	return [{ id: 'blocked', section: 'restore', protocol, outcome: 'fail', note: blocked.join(' ') }]
}

function countLines(plan: Plan): number {
	return (
		2 +
		1 +
		plan.classes.length +
		plan.direct.length +
		plan.feedbackClasses.length +
		LOGIC_CASES.length +
		DRIVEN_CASES.length
	)
}

async function startModule(
	target: Target,
	protocol: Protocol,
	allowed: string[],
	prefetch = false,
	refuse?: (address: string) => boolean,
): Promise<{ module: ConsoleModule; ms: number }> {
	const start = performance.now()
	const module = await startFakeModule({
		host: target.host,
		consolePort: target.oscPort,
		nativePort: target.nativePort,
		config: { protocol, meterPort: target.nativePort, prefetchVariablesOnStartup: prefetch },
		allowSets: allowed,
		refuse,
	})
	return { module, ms: performance.now() - start }
}

const PREFETCH_QUIET_MS = 500

/** Starts a module with prefetch on and waits until its variables stop filling. */
async function prefetchTime(
	target: Target,
	protocol: Protocol,
): Promise<{ ms: number; values: number; defined: number }> {
	const start = performance.now()
	const { module } = await startModule(target, protocol, [], true)
	const filled = (): number => Object.values(module.host.variables).filter((v) => v !== undefined && v !== '').length
	let count = filled()
	let changedAt = performance.now()
	while (performance.now() - changedAt < PREFETCH_QUIET_MS && performance.now() - start < 30_000) {
		await sleep(20)
		const now = filled()
		if (now !== count) {
			count = now
			changedAt = performance.now()
		}
	}
	const ms = changedAt - start
	const defined = Object.keys(module.host.variableDefinitions).length
	await module.stop()
	return { ms, values: count, defined }
}

/**
 * One change over the native protocol, which the console treats as made at the desk: the module must hear it, or
 * something else holds the Subscription.
 */
async function probeSubscription(
	client: WingClient,
	native: NativeClient,
	module: ConsoleModule,
): Promise<number | undefined> {
	const before = await getOnce(client, SUBSCRIPTION_PROBE)
	const now = text(before) ?? '0'
	const other = now === '1' ? '0' : '1'
	const start = performance.now()
	await native.set(SUBSCRIPTION_PROBE, other)
	const heard = await until(() => String(module.received(SUBSCRIPTION_PROBE)?.[0]?.value ?? '') === other, 2000)
	await native.set(SUBSCRIPTION_PROBE, now)
	await pollUntil(client, SUBSCRIPTION_PROBE, (r) => text(r) === now, 1000)
	return heard === undefined ? undefined : performance.now() - start
}

function timingLines(
	reporter: Reporter,
	protocol: Protocol,
	combo: string,
	samples: { id: string; samples: number[]; note?: string; warning?: string }[],
	historyFile: string,
): TimingRecord[] {
	const history = readHistory(historyFile)
	const records: TimingRecord[] = []
	for (const { id, samples: list, note, warning } of samples) {
		const metric = METRICS[id]
		const s = stats(list)
		if (!metric || !s) {
			reporter.line({
				outcome: warning ? 'warn' : 'info',
				cells: [id, metric?.label ?? ''],
				tail: 'no samples',
				note: warning,
			})
			continue
		}
		const warn = [
			...warnings(
				metric,
				s,
				history.filter((h) => h.id === id && h.protocol === protocol && h.combination === combo),
			),
			...(warning ? [warning] : []),
		]
		reporter.line({
			outcome: warn.length ? 'warn' : 'info',
			cells: [id, metric.label],
			tail: `${fmt(s.median).padStart(6)} / ${fmt(s.p95).padStart(6)} / ${fmt(s.max).padStart(6)} ms  (${s.n})`,
			note: [note, ...warn].filter(Boolean).join('; '),
		})
		records.push({ id, protocol, combination: combo, stats: s, at: new Date().toISOString() })
	}
	return records
}

/**
 * The unattended run: preflight, one snapshot, then per protocol one module, the sweep, the class proofs, the
 * feedback proofs, the module-logic cases, the feedbacks the console drives and the timing samplers, each followed by
 * a local restore.
 */
export async function runSession(options: SessionOptions): Promise<RunFile> {
	const { plan, out } = options
	const timing = options.timing ?? 'full'
	const started = Date.now()
	const target = await openTarget(options.emulatorState)
	const pending = unrestoredSnapshot()
	if (pending) {
		await target.stop()
		throw new Error(`An earlier run left ${pending} unrestored. Run yarn test:console:restore first.`)
	}
	const client = await WingClient.open(target.host, target.oscPort)
	const native = await NativeClient.open(target.host, target.nativePort)
	const held: { snapshot?: Snapshot } = {}
	const covered = (path: string): boolean => held.snapshot !== undefined && covers(held.snapshot, path)
	const guard = guardRunner(client, native, covered)
	const attended = options.attended !== undefined
	// Unattended, the module may set only plain values the restore puts back; attended, also a recall, save or delete.
	const refuse = (address: string): boolean => (effectOf(address) === 'set' ? !covered(address) : !attended)
	let identity: Identity
	try {
		identity = await readIdentity(client)
		if (identity.model !== REQUIRED_MODEL) {
			throw new Error(
				`Refusing to run: the console is ${identity.model || 'unknown'}, the checks are for ${REQUIRED_MODEL}`,
			)
		}
	} catch (error) {
		native.close()
		await client.close()
		await target.stop()
		throw error
	}
	const classesHash = `sha256:${createHash('sha256').update(manifest(plan)).digest('hex').slice(0, 16)}`
	const combo = combination(identity, classesHash, target.companion)
	const comboKey = `${combo.console.model} ${combo.console.firmware} Companion ${combo.companion.version} ${combo.module.version}@${combo.module.commit} base ${combo.host.companionModuleBase}`
	const emulator = target.emulator || identity.name === EMULATOR_NAME
	const list = protocols()

	const dir = runDirectory()
	const taken = await takeSnapshot(client, target.host, identity, setPaths(plan))
	held.snapshot = taken
	const snapshotFile = saveSnapshot(taken, dir)
	markUnrestored(snapshotFile)
	let current: ConsoleModule | undefined
	let signalled = false
	const onSignal = (signal: NodeJS.Signals): void => {
		if (signalled) return
		signalled = true
		out.write(
			target.emulator
				? `${signal}: stopping the module; the Emulator stops with the run\n`
				: `${signal}: stopping the module, then restoring the snapshot in a separate process; it reports to ${snapshotFile.replace(/\.json$/, '.restore.log')}\n`,
		)
		const stopped = Promise.race([current?.stop(), sleep(2000)])
		void stopped.finally(() => {
			// The Emulator and its state end with this process; a restore would reach whatever listens on the default ports.
			if (target.emulator) {
				clearUnrestored()
				// eslint-disable-next-line n/no-process-exit
				process.exit(130)
			}
			// Vitest stops on the same Ctrl-C and takes the terminal with it, so the restore reports to a file.
			const log = openSync(snapshotFile.replace(/\.json$/, '.restore.log'), 'a')
			const child = spawn(process.execPath, [new URL('./restore-cli.ts', import.meta.url).pathname, snapshotFile], {
				detached: true,
				stdio: ['ignore', log, log],
				env: { ...process.env, WING_HOST: target.host, WING_OSC_PORT: String(target.oscPort) },
			})
			child.unref()
			// Left running, the checks would keep setting values while the restore runs.
			// eslint-disable-next-line n/no-process-exit
			process.exit(130)
		})
	}
	process.on('SIGINT', onSignal)
	process.on('SIGTERM', onSignal)

	const perProtocol = options.attended ? options.attended.lines + 2 : countLines(plan)
	const reporter = createReporter(out, perProtocol * list.length, options.tty ?? false)
	reporter.header([
		`WING ${combo.console.model} "${identity.name}" ${identity.firmware} at ${target.host}:${target.oscPort}${emulator ? ' (Emulator)' : ''} · ${describeCombination(combo)}`,
		`Protocol ${list.map((p) => p.toUpperCase()).join(' + ')} · snapshot ${taken.leaves.length.toLocaleString('en')} leaves in ${Object.keys(taken.dumps).length} nodes (${Object.keys(taken.dumps).slice(0, 4).join(', ')}${Object.keys(taken.dumps).length > 4 ? ', …' : ''}) · ${attended ? 'attended' : 'unattended: no save, store, delete or scene recall'}`,
	])

	const results: CheckResult[] = []
	const timings: TimingRecord[] = []
	const durationMs: Record<string, number> = {}
	const quarantined = new Set<string>()
	const historyFile = join(dir, '..', 'timings.jsonl')

	try {
		for (const protocol of list) {
			const protocolStart = Date.now()
			const allowed: string[] = []
			reporter.section(`${protocol.toUpperCase()} · Startup`, 2)
			const { module, ms: startMs } = await startModule(target, protocol, allowed, false, refuse)
			current = module
			const startupSamples = [startMs]
			const ok = module.host.status.status === InstanceStatus.Ok
			reporter.line({ outcome: ok ? 'pass' : 'fail', cells: ['module Ok'], tail: ms(startMs) })
			results.push({ id: 'startup', section: 'startup', protocol, outcome: ok ? 'pass' : 'fail', ms: startMs })
			const probe = await probeSubscription(client, native, module)
			reporter.line({
				outcome: probe === undefined ? 'fail' : 'pass',
				cells: [
					probe === undefined
						? 'subscription NOT held: is a Companion connected to this console?'
						: 'subscription held',
				],
				tail: probe === undefined ? '' : `probe event in ${ms(probe)}`,
			})
			results.push({
				id: 'subscription',
				section: 'startup',
				protocol,
				outcome: probe === undefined ? 'fail' : 'pass',
				ms: probe,
			})
			if (probe === undefined) {
				await module.stop()
				throw new Error(
					'The module under test hears no change: stop every Companion connection to this console and run again.',
				)
			}
			const ctx: AutoCtx = {
				protocol,
				emulator,
				plan,
				module,
				client,
				native,
				reporter,
				quarantined,
				allow: (paths) => {
					const refused = paths.filter((p) => refuse(p))
					if (refused.length > 0)
						throw new Error(`Not in the snapshot, or not allowed in this run: ${refused.join(', ')}`)
					allowed.length = 0
					allowed.push(...paths)
				},
				refuses: refuse,
				remember: async (paths) => {
					await extendSnapshot(client, taken, paths, snapshotFile)
				},
			}
			if (options.attended) {
				results.push(...(await options.attended.run(ctx)))
				results.push(...blockedSets(module, reporter, protocol))
				await module.stop()
				const restore = await restoreLocal(client, taken)
				for (const q of restore.quarantined) quarantined.add(q.path)
				durationMs[protocol] = Date.now() - protocolStart
				continue
			}
			const [sweepCheck, classCheck, pressCheck, feedbackCheck, logicCheck, drivenCheck] = unattendedChecks(plan)
			const sections: [string, UnattendedCheck, number][] = [
				['Sweep (Gets only)', sweepCheck, 1],
				['Action classes', classCheck, plan.classes.length],
				['ACTIONS — each pressed once', pressCheck, plan.direct.length],
				['Feedback classes', feedbackCheck, plan.feedbackClasses.length],
				['Module logic', logicCheck, LOGIC_CASES.length],
				['Feedbacks the console drives', drivenCheck, DRIVEN_CASES.length],
			]
			for (const [title, check, size] of sections) {
				reporter.section(`${protocol.toUpperCase()} · ${title}`, size)
				const sectionStart = Date.now()
				results.push(...(await check.run(ctx)))
				durationMs[`${protocol} ${check.name}`] = Date.now() - sectionStart
			}

			const samplers = timingSamplers(timing === 'quick')
			if (timing !== 'off') {
				reporter.section(`${protocol.toUpperCase()} · Timing (median / p95 / max, N)`, 0)
				results.push(...(await samplers.run(ctx)))
			}
			results.push(...blockedSets(module, reporter, protocol))
			await module.stop()
			const prefetchSamples: number[] = []
			let prefetchNote = ''
			if (timing === 'full') {
				for (let i = 0; i < 3; i++) {
					const again = await startModule(target, protocol, [], false, refuse)
					startupSamples.push(again.ms)
					await again.module.stop()
				}
				for (let i = 0; i < 2; i++) {
					const filled = await prefetchTime(target, protocol)
					prefetchSamples.push(filled.ms)
					if (i === 0)
						prefetchNote = `${filled.values.toLocaleString('en')} of ${filled.defined.toLocaleString('en')} variables`
				}
			}
			const fades = results
				.filter((r) => r.protocol === protocol && r.note?.includes(' end '))
				.flatMap((r) => [...(r.note ?? '').matchAll(/end ([+-]?\d+) ms/g)].map((m) => Math.abs(Number(m[1]))))
			if (timing !== 'off') {
				timings.push(
					...timingLines(
						reporter,
						protocol,
						comboKey,
						[
							...samplers.sampled,
							{ id: 'T6', samples: startupSamples },
							{ id: 'T7', samples: prefetchSamples, note: prefetchNote && `filled ${prefetchNote}` },
							{ id: 'T8', samples: fades },
						],
						historyFile,
					),
				)
			}

			const restore = await restoreLocal(client, taken)
			for (const q of restore.quarantined) quarantined.add(q.path)
			reporter.text(
				restore.ok
					? `\nRestore: ${taken.leaves.length.toLocaleString('en')} leaves read back as before (${restore.setsSent} sets) ✓`
					: `\nRestore: ${restore.quarantined.length} leaves quarantined (${restore.quarantined.map((q) => `${q.path} want ${q.expected} got ${q.actual}`).join('; ')}); the run goes on without them`,
			)
			results.push({
				id: 'restore',
				section: 'restore',
				protocol,
				outcome: restore.ok ? 'pass' : 'fail',
				note: restore.quarantined.map((q) => q.path).join(' '),
			})
			durationMs[protocol] = Date.now() - protocolStart
		}
	} catch (error) {
		reporter.text(`\nRun stopped: ${error instanceof Error ? error.message : String(error)}`)
		results.push({ id: 'run', section: 'startup', protocol: list[0], outcome: 'fail', note: String(error) })
	} finally {
		await current?.stop()
		process.off('SIGINT', onSignal)
		process.off('SIGTERM', onSignal)
		native.close()
	}

	const refusedBeforeRestore = guard.refused.length
	const final = await restoreLocal(client, taken)
	const refused = [...new Set(guard.refused)]
	if (refused.length > 0) {
		reporter.text(
			`Refused runner sets: ${refused.join(', ')}${guard.refused.length > refusedBeforeRestore ? ' (the restore left these alone)' : ''}`,
		)
		results.push({ id: 'refused', section: 'restore', protocol: list[0], outcome: 'fail', note: refused.join(' ') })
	}
	await client.close()
	await target.stop()
	if (final.ok) clearUnrestored()
	else
		reporter.text(
			`Snapshot NOT restored: ${final.quarantined.map((q) => q.path).join(', ')}; restore with yarn console:restore`,
		)
	appendHistory(historyFile, timings)

	const id = `${new Date(started).toISOString().replace(/[:.]/g, '-')}-${combo.console.model.toLowerCase()}-${list.join('+')}`
	const run: RunFile = {
		id,
		date: new Date(started).toISOString(),
		protocols: list,
		combination: combo,
		attended,
		emulator,
		results,
		timings,
		durationMs: { ...durationMs, total: Date.now() - started },
		restore: { ok: final.ok, quarantined: final.quarantined.map((q) => q.path) },
	}
	const runFile = join(dir, `generic-${id}.json`)
	writeFileSync(runFile, JSON.stringify(run, null, '\t'))
	summary(out, run, runFile)
	const named = (ids: string[]): string => (ids.length ? ` (${ids.join(', ')})` : '')
	for (const p of run.protocols) {
		const pressed = run.results.filter((r) => r.protocol === p && r.section === 'actions' && r.keys)
		const n = (o: string): number => pressed.filter((r) => r.outcome === o).length
		const notPressed = pressed.filter((r) => r.outcome === 'skip' || r.outcome === 'info')
		out.write(
			`  ${p.toUpperCase()} actions pressed directly: ${n('pass')} ✓ · ${n('fail')} ✗ · ${n('info')} Emulator gap · ${n('skip')} skipped${named(notPressed.map((r) => `${r.actionId}: ${r.note ?? ''}`))} · ${ms(run.durationMs[`${p} actions`] ?? 0)}\n`,
		)
	}
	for (const c of coverage(
		plan,
		LOGIC_CASES.flatMap((l) => l.actions),
	)) {
		const gap = [...c.byClass, ...(c.kind === 'actions' ? plan.uncoveredActions : [])]
		const first =
			c.kind === 'actions'
				? `${c.unattended.length} pressed directly (in the ACTIONS section or a module-logic case)`
				: `${c.unattended.length} unattended`
		out.write(
			`  ${c.kind}: ${c.total} · ${first} · ${c.attended.length} attended${named(c.attended)} · ${c.notCovered.length} not covered${named(c.notCovered)} · ${c.exempt.length} exempt${named(c.exempt)}${c.kind === 'actions' ? ` · ${gap.length} gap${named(gap)}` : ''}\n`,
		)
	}
	return run
}

function summary(out: Out, run: RunFile, runFile: string): void {
	out.write(`\n${rule()}\n`)
	out.write(`           pass  fail  skip  attended   time\n`)
	for (const p of run.protocols) {
		const mine = run.results.filter((r) => r.protocol === p)
		const n = (o: string): string => String(mine.filter((r) => r.outcome === o).length).padStart(5)
		out.write(
			`  ${p.toUpperCase().padEnd(7)}${n('pass')} ${n('fail')} ${n('skip')}     ${n('attended')}   ${ms(run.durationMs[p] ?? 0)}\n`,
		)
	}
	for (const p of run.protocols) {
		const t = run.timings.filter((x) => x.protocol === p)
		if (t.length)
			out.write(
				`  ${p.toUpperCase()} timing  ${t.map((x) => `${x.id} ${fmt(x.stats.median)}/${fmt(x.stats.p95)} ms`).join(' · ')}\n`,
			)
	}
	out.write(
		`  total ${ms(run.durationMs.total)} · restore ${run.restore.ok ? 'ok' : `quarantined ${run.restore.quarantined.join(', ')}`}\n`,
	)
	out.write(`  run file: ${runFile}\n`)
}
