import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeAll, describe, expect, test } from 'vitest'
import type { AutoCtx, CheckResult } from './checks.ts'
import { plansPerModel } from './models.ts'
import type { Plan } from './plan.ts'
import {
	deriveEntries,
	newest,
	notRecorded,
	recordRun,
	renderTable,
	type LedgerEntry,
	type ModelName,
	type RunSummary,
} from './results.ts'
import { runClassProof } from './proofs.ts'
import { createReporter } from './reporter.ts'
import type { RunFile } from './session.ts'
import { companionVersion, type Combination } from './target.ts'

let plans: Record<ModelName, Plan>

beforeAll(async () => {
	plans = await plansPerModel()
}, 60_000)

const combination: Combination = {
	console: { model: 'Compact', firmware: '3.1.1-0-g054c7f4b', name: 'WING-Compact-1' },
	companion: { version: '5.1.3' },
	module: { version: '3.0.0-beta.1', commit: 'abc1234', dirty: false },
	host: { kind: 'fake-host', companionModuleBase: '2.1.3', node: '26.13.1' },
	suite: { kind: 'generic', classes: 'sha256:x' },
}

function pass(key: string, actionId: string, path: string): CheckResult {
	return { id: key, key, section: 'actions', protocol: 'osc', outcome: 'pass', actionId, path }
}

function run(results: CheckResult[], over: Partial<RunFile> = {}): RunFile {
	return {
		id: 'r1',
		date: '2026-12-24T00:00:00Z',
		protocols: ['osc'],
		combination,
		attended: false,
		emulator: false,
		results: [{ id: 'sweep', section: 'sweep', protocol: 'osc', outcome: 'pass', paths: [] }, ...results],
		timings: [],
		durationMs: {},
		restore: { ok: true, quarantined: [] },
		...over,
	}
}

const fader = [pass('fader number', 'set-fader', '/ch/40/fdr'), pass('fader fade', 'set-fader', '/ch/40/fdr')]

describe('the results record', () => {
	test('the pressed action counts as direct, the rest of its classes by class', () => {
		const entries = deriveEntries({ ...run(fader), model: 'Compact' }, plans.Compact)
		const byRow = new Map(entries.map((e) => [e.row, e]))
		expect(byRow.get('set-fader/ch')).toMatchObject({ outcome: 'pass', basis: 'direct', protocol: 'osc' })
		expect(byRow.get('set-fader/bus')).toMatchObject({ outcome: 'pass', basis: 'class' })
		expect(entries.every((e) => e.protocol === 'osc')).toBe(true)
	})

	test('a row is direct only when every one of its classes was pressed with its own action', () => {
		const mixed = [pass('fader number', 'set-fader', '/ch/40/fdr'), pass('fader fade', 'set-panorama', '/ch/40/fdr')]
		const entries = deriveEntries({ ...run(mixed), model: 'Compact' }, plans.Compact)
		expect(entries.find((e) => e.row === 'set-fader/ch')).toMatchObject({ outcome: 'pass', basis: 'class' })
	})

	test('a direct press counts for its own row only, a failed one too', () => {
		const direct = (outcome: 'pass' | 'fail', actionId: string): CheckResult => ({
			...pass('fader number', actionId, '/ch/40/fdr'),
			id: actionId,
			keys: ['fader number', 'fader fade'],
			outcome,
		})
		const entries = deriveEntries(
			{ ...run([...fader, direct('pass', 'fader-delta'), direct('fail', 'restore-fader')]), model: 'Compact' },
			plans.Compact,
		)
		const byRow = new Map(entries.map((e) => [e.row, e]))
		expect(byRow.get('fader-delta/ch')).toMatchObject({ outcome: 'pass', basis: 'direct' })
		expect(byRow.get('restore-fader/ch')).toMatchObject({ outcome: 'fail' })
		expect(byRow.get('set-fader/ch')).toMatchObject({ outcome: 'pass', basis: 'direct' })
		expect(byRow.get('undo-fader-delta/ch')).toMatchObject({ outcome: 'pass', basis: 'class' })
	})

	test('a row with a class that did not run gets no entry', () => {
		const entries = deriveEntries({ ...run([fader[0]]), model: 'Compact' }, plans.Compact)
		expect(entries.find((e) => e.row === 'set-fader/ch')).toBeUndefined()
	})

	test('a failed class or a path missing in the sweep is a fault on the row', () => {
		const failed = run([{ ...fader[0], outcome: 'fail', want: '-6', got: '-7' }, fader[1]])
		expect(
			deriveEntries({ ...failed, model: 'Compact' }, plans.Compact).find((e) => e.row === 'set-fader/ch'),
		).toMatchObject({
			outcome: 'fail',
			note: expect.stringContaining('want -6 got -7') as unknown,
		})
		const missing = run(fader)
		missing.results[0].paths = ['/bus/3/fdr']
		expect(
			deriveEntries({ ...missing, model: 'Compact' }, plans.Compact).find((e) => e.row === 'set-fader/bus'),
		).toMatchObject({
			outcome: 'fail',
		})
	})

	test('a class whose paths were all quarantined by an earlier restore is skipped, not a fault on its rows', async () => {
		const proof = plans.Compact.classes.find((c) => c.key === 'fader number')
		if (!proof?.path) throw new Error('no fader class')
		const ctx = {
			protocol: 'osc',
			emulator: false,
			reporter: createReporter({ write: () => undefined }, 1),
			quarantined: new Set([proof.path, ...proof.alternatives.map((a) => a.path)]),
		} as unknown as AutoCtx
		const result = await runClassProof(ctx, proof)
		expect(result.outcome).toBe('skip')
		const entries = deriveEntries({ ...run([result, fader[1]]), model: 'Compact' }, plans.Compact)
		expect(entries.find((e) => e.row === 'set-fader/ch')).toBeUndefined()
	})

	test('the Emulator and a dirty tree never write', () => {
		expect(notRecorded(run([], { emulator: true }))).toMatch(/Emulator/)
		expect(
			notRecorded(run([], { combination: { ...combination, module: { ...combination.module, dirty: true } } })),
		).toMatch(/changes/)
		expect(notRecorded(run(fader, { restore: { ok: false, quarantined: ['/ch/40/col'] } }))).toMatch(/not restored/)
		const blocked = { id: 'blocked', section: 'restore', protocol: 'osc', outcome: 'fail', note: '/ch/1/fdr' } as const
		expect(notRecorded(run([...fader, blocked]))).toMatch(/blocked/)
		const dir = mkdtempSync(join(tmpdir(), 'wing-record-'))
		const out = { write: () => {} }
		expect(recordRun(run(fader, { emulator: true }), plans.Compact, out, dir)).toEqual([])
		expect(recordRun(run(fader), plans.Compact, out, dir).length).toBeGreaterThan(0)
		expect(readFileSync(join(dir, 'ledger.jsonl'), 'utf8')).toContain('"set-fader/ch"')
	})

	test('a run records the Companion version next to the module, model and firmware', () => {
		const dir = mkdtempSync(join(tmpdir(), 'wing-record-'))
		recordRun(run(fader), plans.Compact, { write: () => {} }, dir)
		const summary = JSON.parse(readFileSync(join(dir, 'runs', 'r1.json'), 'utf8')) as RunSummary
		expect(summary.combination.companion).toEqual({ version: '5.1.3' })
		expect(summary.combination.host.companionModuleBase).toBe('2.1.3')
	})

	test('a run against a console needs COMPANION_VERSION, an Emulator run does not', () => {
		expect(() => companionVersion(false, {})).toThrow(/COMPANION_VERSION/)
		expect(() => companionVersion(false, { COMPANION_VERSION: ' ' })).toThrow(/COMPANION_VERSION/)
		expect(companionVersion(false, { COMPANION_VERSION: '5.1.3' })).toBe('5.1.3')
		expect(companionVersion(true, {})).toBe('emulator')
	})

	const runs = new Map<string, RunSummary>([
		['old', { id: 'old', date: '', protocols: ['osc'], combination, attended: false }],
		['new', { id: 'new', date: '', protocols: ['osc'], combination, attended: false }],
	])
	const entry = (over: Partial<LedgerEntry>): LedgerEntry => ({
		row: 'set-fader/ch',
		kind: 'action',
		protocol: 'osc',
		model: 'Compact',
		outcome: 'pass',
		basis: 'direct',
		evidence: [],
		run: 'old',
		...over,
	})
	const rowOf = (table: string, key: string): string => {
		const row = plans.Compact.rows.find((r) => r.key === key)
		return table.split('\n').find((l) => l.startsWith(`| ${row?.actionName} | Channel:`)) ?? ''
	}

	test('the entry of the newer run wins, whatever the ledger order', () => {
		const ledger = [entry({ run: 'new' }), entry({ outcome: 'fail', run: 'old' })]
		const runs = new Map([
			['old', { date: '2026-12-01T00:00:00Z' }],
			['new', { date: '2026-12-20T00:00:00Z' }],
		])
		expect(newest(ledger, runs).get('action set-fader/ch osc Compact')?.run).toBe('new')
	})

	test('a run fills only its own protocol, and a newer fault replaces an older pass', () => {
		const table = renderTable({
			plans,
			ledger: [entry({}), entry({ outcome: 'fail', run: 'new', note: 'want -6 got -7' })],
			runs,
		})
		const line = rowOf(table, 'set-fader/ch')
		const cells = line.split(' | ')
		expect(cells[3]).toBe('unattended')
		expect(cells[4]).toBe('✗ 1/3')
		expect(cells[5]).toContain('✗ Compact 3.1.1 Companion 5.1.3 b1@abc1234 (want -6 got -7)')
		expect(cells[6]).toBe('')
	})

	test('a fault on one model shows next to passes on the others', () => {
		const table = renderTable({
			plans,
			ledger: [
				entry({ model: 'Rack', outcome: 'fail', note: 'x' }),
				entry({ model: 'Compact' }),
				entry({ model: 'Full', basis: 'class' }),
			],
			runs,
		})
		const detail = rowOf(table, 'set-fader/ch').split(' | ')[5]
		expect(detail).toContain('✗ Rack')
		expect(detail).toContain('✓ Compact')
		expect(detail).toContain('✓· Full')
	})

	test('a class pass is shown apart from a direct one', () => {
		const table = renderTable({ plans, ledger: [entry({ basis: 'class' })], runs })
		expect(rowOf(table, 'set-fader/ch').split(' | ')[4]).toBe('· 1/3')
	})

	test("the owner's confirmation at the desk shows like a direct pass, with its note", () => {
		const note = 'confirmed by the owner at the desk'
		const table = renderTable({ plans, ledger: [entry({ basis: 'owner', attended: true, note })], runs })
		const cells = rowOf(table, 'set-fader/ch').split(' | ')
		expect(cells[4]).toBe('◐ 1/3')
		expect(cells[5]).toBe(`✓ Compact 3.1.1 Companion 5.1.3 b1@abc1234 (${note})`)
	})

	test('"all" counts only the models where the variant exists', () => {
		const rackOnly = plans.Rack.rows.find((r) => !plans.Compact.rows.some((c) => c.key === r.key))
		expect(rackOnly).toBeDefined()
		const key = rackOnly?.key ?? ''
		const table = renderTable({ plans, ledger: [entry({ row: key, model: 'Rack' })], runs })
		const line =
			table.split('\n').find((l) => l.includes(`| ${rackOnly?.actionName} |`) && l.includes('| Rack |')) ?? ''
		expect(line.split(' | ')[4]).toBe('●')
	})

	test('saves, deletes and scene recalls are attended rows, empty until an attended run fills them', () => {
		const table = renderTable({ plans, ledger: [], runs })
		for (const name of ['WLive: Delete Session', 'WLive: Format Card', 'Save', 'Recall Scene by Number']) {
			const line = table.split('\n').find((l) => l.startsWith(`| ${name} |`)) ?? ''
			expect(
				line.split('|').map((c) => c.trim()),
				name,
			).toEqual(['', name, expect.any(String), 'all', 'attended', '', '', '', '', ''])
		}
		const format = plans.Compact.classes.find((c) => c.actions.includes('format-card'))
		const results: CheckResult[] = [
			{
				id: format?.id ?? '',
				key: format?.key,
				section: 'actions',
				protocol: 'osc',
				outcome: 'pass',
				actionId: 'format-card',
				path: '/cards/wlive/1/$ctl/formatsdcard',
			},
		]
		const attended = deriveEntries({ ...run(results), attended: true, model: 'Compact' }, plans.Compact)
		expect(attended.map((e) => [e.row, e.outcome, e.basis])).toEqual([['format-card/cards', 'pass', 'direct']])
		const unattended = deriveEntries({ ...run([]), model: 'Compact' }, plans.Compact)
		expect(unattended.some((e) => e.row === 'format-card/cards')).toBe(false)
	})

	test('a failed recall by name, which speaks only for its own row, leaves the other scene rows passed', () => {
		const scene = plans.Compact.classes.filter((c) => c.actions.includes('recall-scene-by-name'))
		const results = scene.flatMap((c): CheckResult[] => [
			{ ...pass(c.key, 'recall-scene-by-number', '/$ctl/lib/$actionidx'), id: c.id },
			{
				...pass(c.key, 'recall-scene-by-name', '/$ctl/lib/$actionidx'),
				id: c.id,
				keys: [c.key],
				outcome: 'fail',
			},
		])
		const entries = deriveEntries({ ...run(results), attended: true, model: 'Compact' }, plans.Compact)
		const outcome = (row: string) => entries.find((e) => e.row === row)?.outcome
		expect(scene.length).toBeGreaterThan(0)
		expect(outcome('recall-scene-by-number/$ctl')).toBe('pass')
		expect(outcome('send-library-action/$ctl')).toBe('pass')
		expect(outcome('recall-scene-by-name/$ctl')).toBe('fail')
	})
})
