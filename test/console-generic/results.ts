import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Protocol } from '../../src/config.ts'
import type { CheckResult } from './checks.ts'
import type { Plan, Row } from './plan.ts'
import type { Out } from './reporter.ts'
import type { RunFile } from './session.ts'
import type { Combination } from './target.ts'

export const MODELS = ['Compact', 'Full', 'Rack'] as const
export type ModelName = (typeof MODELS)[number]

export interface LedgerEntry {
	row: string
	kind: 'action' | 'feedback'
	protocol: Protocol
	model: string
	outcome: 'pass' | 'fail'
	/**
	 * `direct`: the row's own action or feedback ran in the proof; `class`: another member of each of its classes did;
	 * `owner`: the owner confirmed it at the desk during `run`. An owner entry is added by hand and shows like a direct
	 * pass, with its note.
	 */
	basis: 'direct' | 'class' | 'owner'
	evidence: string[]
	note?: string
	run: string
	attended?: boolean
}

export interface RunSummary {
	id: string
	date: string
	protocols: Protocol[]
	combination: Combination
	attended: boolean
}

export const RECORD_DIR = fileURLToPath(new URL('../../docs/console-verification/', import.meta.url))
export const LEDGER_FILE = join(RECORD_DIR, 'ledger.jsonl')
export const TABLE_FILE = join(RECORD_DIR, 'generic.md')

export function readLedger(file = LEDGER_FILE): LedgerEntry[] {
	if (!existsSync(file)) return []
	return readFileSync(file, 'utf8')
		.split('\n')
		.filter(Boolean)
		.map((l) => JSON.parse(l) as LedgerEntry)
}

export function readRuns(dir = join(RECORD_DIR, 'runs')): Map<string, RunSummary> {
	const runs = new Map<string, RunSummary>()
	if (!existsSync(dir)) return runs
	for (const name of readdirSync(dir)
		.filter((n) => n.endsWith('.json'))
		.sort()) {
		const run = JSON.parse(readFileSync(join(dir, name), 'utf8')) as RunSummary
		runs.set(run.id, run)
	}
	return runs
}

/** The ledger entries a run gives each row it fully covered; a row with a class that did not run gets none. */
export function deriveEntries(
	run: Pick<RunFile, 'id' | 'results' | 'protocols'> & { model: string; attended?: boolean },
	plan: Plan,
): LedgerEntry[] {
	const entries: LedgerEntry[] = []
	for (const protocol of run.protocols) {
		const mine = run.results.filter((r) => r.protocol === protocol)
		const sweepFails = new Set(mine.filter((r) => r.section === 'sweep').flatMap((r) => r.paths ?? []))
		const sweepRan = mine.some((r) => r.id === 'sweep')
		const derive = (row: Row, kind: 'action' | 'feedback', section: 'actions' | 'feedbacks'): void => {
			const byKey = new Map<string, CheckResult[]>()
			const ownRow = (r: CheckResult): boolean =>
				(r.actionId === row.actionId || r.feedbackId === row.actionId) && r.path?.split('/')[1] === row.family
			// A direct press says something only about its own row; a class proof speaks for every row of its class.
			for (const r of mine.filter((x) => x.section === section && x.key && (!x.keys || ownRow(x)))) {
				for (const key of new Set([r.key as string, ...(r.keys ?? [])])) byKey.set(key, [...(byKey.get(key) ?? []), r])
			}
			const proofs = kind === 'action' ? plan.classes : plan.feedbackClasses
			const evidence: string[] = []
			let failed: string | undefined
			// An attended run has no sweep: its rows are those of the classes its checks prove.
			let complete = sweepRan || run.attended === true
			let direct = row.classes.length > 0
			for (const key of row.classes) {
				const results = byKey.get(key) ?? []
				const id = proofs.find((p) => p.key === key)?.id ?? key
				evidence.push(id)
				const fail = results.find((r) => r.outcome === 'fail')
				if (fail) failed ??= `${id}: want ${fail.want ?? '?'} got ${fail.got ?? '?'}`
				if (!results.some((r) => r.outcome === 'pass')) complete = false
				const pressedHere = results.some((r) => r.outcome === 'pass' && ownRow(r))
				if (!pressedHere) direct = false
			}
			const missing = row.paths.filter((p) => sweepFails.has(p))
			if (missing.length)
				failed ??= `sweep: no answer for ${missing[0]}${missing.length > 1 ? ` and ${missing.length - 1} more` : ''}`
			if (sweepRan) evidence.push('sweep')
			if (!failed && !complete) return
			entries.push({
				row: row.key,
				kind,
				protocol,
				model: run.model,
				outcome: failed ? 'fail' : 'pass',
				basis: direct ? 'direct' : 'class',
				evidence,
				...(failed && { note: failed }),
				run: run.id,
			})
		}
		for (const row of plan.rows) derive(row, 'action', 'actions')
		for (const row of plan.feedbackRows) derive(row, 'feedback', 'feedbacks')
	}
	return entries
}

/**
 * Per row, protocol and model the entry of the newest run wins, pass or fail, so a regression shows at once. Runs are
 * ordered by date, not by ledger line, which a merge can reorder; lines of one run keep their order.
 */
export function newest(
	ledger: readonly LedgerEntry[],
	runs: ReadonlyMap<string, Pick<RunSummary, 'date'>>,
): Map<string, LedgerEntry> {
	const dated = ledger.map((e, line) => ({ e, line, date: runs.get(e.run)?.date ?? '' }))
	dated.sort((a, b) => a.date.localeCompare(b.date) || a.line - b.line)
	const out = new Map<string, LedgerEntry>()
	for (const { e } of dated) out.set(`${e.kind} ${e.row} ${e.protocol} ${e.model}`, e)
	return out
}

export interface TableInput {
	/** The plan per model: the rows that exist on it. */
	plans: Partial<Record<ModelName, Plan>>
	ledger: readonly LedgerEntry[]
	runs: ReadonlyMap<string, RunSummary>
}

const FAMILY: Record<string, string> = {
	ch: 'Channel',
	aux: 'Aux',
	bus: 'Bus',
	mtx: 'Matrix',
	main: 'Main',
	dca: 'DCA',
	fx: 'FX',
	io: 'Input/Output',
	$ctl: 'Control',
	cfg: 'Config',
	play: 'USB player',
	rec: 'USB recorder',
	cards: 'Cards',
	mgrp: 'Mute group',
	$stat: 'Status',
}

function shortCombo(run: RunSummary | undefined, entry: LedgerEntry): string {
	if (!run) return entry.model
	const c = run.combination
	const version = c.module.version.replace(/^(\d+\.\d+\.\d+)-beta\.(\d+)$/, 'b$2').replace(/^(\d+\.\d+\.\d+)$/, '$1')
	const firmware = c.console.firmware.replace(/-.*/, '')
	return `${entry.model} ${firmware} Companion ${c.companion.version} ${version}@${c.module.commit}`
}

function cell(entries: LedgerEntry[], exists: ModelName[], runs: ReadonlyMap<string, RunSummary>): [string, string] {
	if (entries.length === 0) return ['', '']
	const fails = entries.filter((e) => e.outcome === 'fail')
	const direct = entries.filter((e) => e.outcome === 'pass' && e.basis !== 'class')
	const byClass = entries.filter((e) => e.outcome === 'pass' && e.basis === 'class')
	const m = exists.length
	const summary = fails.length
		? `✗ ${fails.length}/${m}`
		: direct.length === m
			? '●'
			: direct.length > 0
				? `◐ ${direct.length}/${m}`
				: `· ${byClass.length}/${m}`
	const detail = [...fails, ...direct, ...byClass]
		.map((e) => {
			const mark = e.outcome === 'fail' ? '✗' : e.basis === 'class' ? '✓·' : '✓'
			return `${mark} ${shortCombo(runs.get(e.run), e)}${e.note ? ` (${e.note.replaceAll('|', '/')})` : ''}`
		})
		.join(' · ')
	return [summary, detail]
}

function variantOf(row: Row): string {
	return `${FAMILY[row.family] ?? row.family}: ${row.classes.join(', ')}`
}

/** `attended` when only `yarn console:attended` can prove one of the row's classes. */
function runOf(row: Row, plans: readonly Plan[], kind: 'action' | 'feedback'): string {
	const classes = plans.flatMap((p): { key: string; tier: string }[] =>
		kind === 'action' ? p.classes : p.feedbackClasses,
	)
	const attended = row.classes.some((key) => classes.some((c) => c.key === key && c.tier === 'attended'))
	return attended ? 'attended' : 'unattended'
}

export function renderTable(input: TableInput): string {
	const best = newest(input.ledger, input.runs)
	const lines: string[] = [
		'# Console verification (generic suite)',
		'',
		"Generated by `yarn console:record` from `ledger.jsonl` and the module's actions and feedbacks. Do not edit by hand.",
		'',
		'An empty cell means not verified. Run names the command that proves the row: `yarn console:run` (unattended) or `yarn console:attended` (attended: scene recalls, saves, deletes, and the checks that need a person at the console). Per protocol: `●` passed directly on every model the variant exists on, `◐ n/m` passed directly on some, `· n/m` passed only by class (another action of each of its classes was pressed), `✗` the newest entry on some model is a fault. In the detail, `✓` is a direct pass, `✓·` a pass by class, `✗` a fault; each names the model, firmware, Companion version and module version@commit. Results from the WING Emulator are never recorded.',
		'',
	]
	for (const kind of ['action', 'feedback'] as const) {
		const rows = new Map<string, { row: Row; exists: ModelName[] }>()
		for (const model of MODELS) {
			const plan = input.plans[model]
			if (!plan) continue
			for (const row of kind === 'action' ? plan.rows : plan.feedbackRows) {
				const known = rows.get(row.key) ?? { row, exists: [] }
				known.exists.push(model)
				rows.set(row.key, known)
			}
		}
		const total = Object.keys(input.plans).length
		lines.push(`## ${kind === 'action' ? 'Actions' : 'Feedbacks'}`, '')
		lines.push(
			`| ${kind === 'action' ? 'Action' : 'Feedback'} | Variant | Exists on | Run | OSC | OSC detail | Native | Native detail |`,
		)
		lines.push('| --- | --- | --- | --- | --- | --- | --- | --- |')
		const sorted = [...rows.values()].sort(
			(a, b) => a.row.actionName.localeCompare(b.row.actionName) || a.row.key.localeCompare(b.row.key),
		)
		for (const { row, exists } of sorted) {
			const cells = (['osc', 'native'] as const).flatMap((protocol) =>
				cell(
					exists.flatMap((model) => best.get(`${kind} ${row.key} ${protocol} ${model}`) ?? []),
					exists,
					input.runs,
				),
			)
			const where = exists.length === total ? 'all' : exists.join(', ')
			const run = runOf(row, Object.values(input.plans), kind)
			lines.push(
				`| ${row.actionName.replaceAll('|', '/')} | ${variantOf(row)} | ${where} | ${run} | ${cells.join(' | ')} |`,
			)
		}
		lines.push('')
	}
	return lines.join('\n')
}

const RUN_FAULTS = new Set(['run', 'blocked', 'refused'])

export function notRecorded(
	run: Pick<RunFile, 'emulator' | 'combination' | 'restore'> & { results?: RunFile['results'] },
): string | undefined {
	if (run.emulator) return 'a run against the Emulator never is'
	if (run.combination.module.dirty) return 'the working tree has changes; commit them and run again'
	if (!run.restore.ok) return 'the snapshot was not restored'
	const fault = run.results?.find((r) => RUN_FAULTS.has(r.id) && r.outcome === 'fail')
	if (fault) return `the run itself failed (${fault.id}): ${fault.note ?? ''}`
	return undefined
}

/** Appends the run's entries to the ledger and writes its combination; the caller rebuilds the table. */
export function recordRun(run: RunFile, plan: Plan, out: Out, dir = RECORD_DIR): LedgerEntry[] {
	const entries = deriveEntries({ ...run, model: run.combination.console.model }, plan)
	const pass = entries.filter((e) => e.outcome === 'pass')
	const rows = (plan.rows.length + plan.feedbackRows.length) * run.protocols.length
	const counts = `${pass.length} ✓ (${pass.filter((e) => e.basis === 'direct').length} direct, ${pass.filter((e) => e.basis === 'class').length} by class) · ${entries.length - pass.length} ✗ · ${rows - entries.length} empty`
	const why = notRecorded(run)
	if (why) {
		out.write(`  rows: ${counts} · not recorded: ${why}\n`)
		return []
	}
	mkdirSync(join(dir, 'runs'), { recursive: true })
	const summary: RunSummary = {
		id: run.id,
		date: run.date,
		protocols: run.protocols,
		combination: run.combination,
		attended: run.attended,
	}
	writeFileSync(join(dir, 'runs', `${run.id}.json`), JSON.stringify(summary, null, '\t') + '\n')
	for (const e of entries) appendFileSync(join(dir, 'ledger.jsonl'), JSON.stringify(e) + '\n')
	out.write(`  rows: ${counts} → ${join(dir, 'ledger.jsonl')}\n`)
	return entries
}
