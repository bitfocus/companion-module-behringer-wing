import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { ConsoleIdentity } from './console.ts'
import type { LiveCase } from './plan.ts'
import type { CaseResult, RunResult } from './run.ts'
import type { DocChange, DocRow } from './verification-doc.ts'

export interface RunMeta {
	target: 'console' | 'emulator'
	console: ConsoleIdentity
	moduleCommit: string
	startedAt: string
	settings: Record<string, unknown>
}

export interface Report {
	meta: RunMeta
	result: RunResult
	doc?: { changes: DocChange[]; unmatched: DocRow[] }
}

const STATUS_LABEL: Record<CaseResult['status'], string> = { pass: 'PASS', fail: 'FAIL', unverified: 'UNVERIFIED' }

/** One line of the live terminal table. */
export function formatCaseLine(result: CaseResult): string {
	const feedback = result.feedback ? `  feedback ${result.feedback}` : ''
	const reason = result.reason ? `  ${result.reason}` : ''
	return `${STATUS_LABEL[result.status].padEnd(10)} ${result.id.padEnd(40)} ${String(result.durationMs).padStart(6)} ms${feedback}${reason}`
}

export function formatPlan(run: LiveCase[], skipped: { case: LiveCase; reason: string }[]): string {
	const lines = [`${'CASE'.padEnd(40)} ${'TIER'.padEnd(11)} ${'CATEGORY'.padEnd(10)} STEPS / SKIP REASON`]
	const tier = (each: LiveCase): string => (each.destructive ? 'destructive' : '').padEnd(11)
	for (const each of run) {
		const steps = each.steps.map((s) => `${s.actionId} ${JSON.stringify(s.options)}`).join(' → ')
		lines.push(`${each.id.padEnd(40)} ${tier(each)} ${each.category.padEnd(10)} ${steps}`)
	}
	for (const { case: each, reason } of skipped) {
		lines.push(`${each.id.padEnd(40)} ${tier(each)} ${each.category.padEnd(10)} skipped: ${reason}`)
	}
	lines.push('', `${run.length} to run, ${skipped.length} skipped`)
	return lines.join('\n')
}

export function summarize(result: RunResult): string {
	const count = (status: CaseResult['status']): number => result.cases.filter((c) => c.status === status).length
	const effects = result.cases.filter((c) => c.sideEffects).length
	const sideEffects = effects > 0 ? ` (${effects} with side effects)` : ''
	const restore = result.restore.ok ? 'restore verified' : `RESTORE FAILED for ${result.restore.failed.join(', ')}`
	const aborted = result.aborted ? ', stopped early' : ''
	return (
		`${count('pass')} pass, ${count('fail')} fail${sideEffects}, ${count('unverified')} unverified, ${result.skipped.length} skipped` +
		` in ${(result.durationMs / 1000).toFixed(1)} s${aborted}; ${restore}`
	)
}

function captureLine(capture: NonNullable<RunResult['capture']>): string {
	const by = (method: string): string[] =>
		Object.entries(capture.methods)
			.filter(([, m]) => m === method)
			.map(([node]) => node)
	const nodeData = by('node data')
	const leafByLeaf = by('leaf by leaf')
	return [
		`${capture.leaves} leaves`,
		...(nodeData.length > 0 ? [`node data for ${nodeData.join(', ')}`] : []),
		...(leafByLeaf.length > 0 ? [`leaf by leaf for ${leafByLeaf.join(', ')}`] : []),
	].join('; ')
}

const cell = (text: string): string => text.replace(/\|/g, '\\|').replace(/\n/g, ' ')

function markdown(report: Report): string {
	const { meta, result } = report
	const lines = [
		`# Live Run ${meta.startedAt}`,
		'',
		`- Target: ${meta.target}, ${meta.console.modelName} "${meta.console.name}" at ${meta.console.address}`,
		`- Firmware: ${meta.console.firmware}`,
		`- Module commit: ${meta.moduleCommit}`,
		`- Settings: \`${JSON.stringify(meta.settings)}\``,
		`- Result: ${summarize(result)}`,
		...(result.capture ? [`- Sandbox capture: ${captureLine(result.capture)}`] : []),
		'',
		'## Cases',
		'',
		'| Case | Status | Reason | Feedback | Time |',
		'| --- | --- | --- | --- | --- |',
		...result.cases.map(
			(c) =>
				`| ${c.id} | ${STATUS_LABEL[c.status]} | ${cell(c.reason ?? '')} | ${c.feedback ?? ''} | ${c.durationMs} ms |`,
		),
		'',
		'## Read-backs',
		'',
		'| Case | Step | Path | Before | Expected | Actual | |',
		'| --- | --- | --- | --- | --- | --- | --- |',
		...result.cases.flatMap((c) =>
			c.checks.map(
				(k) =>
					`| ${c.id} | ${k.step} | \`${k.path}\` | ${cell(k.before)} | ${cell(k.expected)} | ${cell(k.actual)} | ${k.ok ? 'ok' : 'DIFFERS'} |`,
			),
		),
	]
	const effects = result.cases.filter((c) => c.sideEffects)
	if (effects.length > 0) {
		lines.push(
			'',
			'## Side effects',
			'',
			'| Case | Side effect | Path | Before | After |',
			'| --- | --- | --- | --- | --- |',
		)
		for (const c of effects) {
			for (const set of c.sideEffects!.module)
				lines.push(`| ${c.id} | module | \`${set.path}\` | | Set ${cell(set.value)} |`)
			for (const change of c.sideEffects!.console) {
				lines.push(
					`| ${c.id} | console | \`${change.path}\` | ${cell(change.before ?? '(absent)')} | ${cell(change.after ?? '(absent)')} |`,
				)
			}
		}
	}
	const leftover = result.cases.filter((c) => c.leftover)
	if (leftover.length > 0) {
		lines.push('', '## Not back after the case', '', '| Case | Path | Baseline | Now |', '| --- | --- | --- | --- |')
		for (const c of leftover) {
			for (const change of c.leftover!) {
				lines.push(
					`| ${c.id} | \`${change.path}\` | ${cell(change.before ?? '(absent)')} | ${cell(change.after ?? '(absent)')} |`,
				)
			}
		}
	}
	const logged = result.cases.filter((c) => c.logs.length > 0)
	if (logged.length > 0) {
		lines.push('', '## Module log', '')
		for (const c of logged) for (const line of c.logs) lines.push(`- ${c.id}: ${line}`)
	}
	lines.push('', '## Skipped', '', '| Case | Reason |', '| --- | --- |')
	lines.push(...result.skipped.map((s) => `| ${s.id} | ${cell(s.reason)} |`))
	lines.push('', '## Restore', '', result.restore.ok ? 'Every snapshot path read back as before.' : '')
	if (!result.restore.ok) lines.push(`Not restored: ${result.restore.failed.map((p) => `\`${p}\``).join(', ')}`)
	if (report.doc) {
		lines.push('', '## Console verification table', '')
		for (const change of report.doc.changes) {
			lines.push(
				`- ${change.kind} ${change.category}: ${change.action} / ${change.variant || '(no variant)'} → ${change.status}`,
			)
		}
		if (report.doc.unmatched.length > 0) {
			lines.push('', 'Rows of covered actions this run did not match:', '')
			for (const row of report.doc.unmatched)
				lines.push(`- ${row.category}: ${row.action} / ${row.variant || '(no variant)'}`)
		}
	}
	return lines.join('\n') + '\n'
}

/** @returns the paths written */
export function writeReport(dir: string, report: Report): { json: string; markdown: string } {
	const stamp = report.meta.startedAt.replace(/[:.]/g, '-')
	const folder = join(dir, report.meta.startedAt.slice(0, 10))
	mkdirSync(folder, { recursive: true })
	const json = join(folder, `run-${stamp}.json`)
	const md = join(folder, `run-${stamp}.md`)
	writeFileSync(json, JSON.stringify(report, null, '\t') + '\n')
	writeFileSync(md, markdown(report))
	return { json, markdown: md }
}
