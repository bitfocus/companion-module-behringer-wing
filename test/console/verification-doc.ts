import type { CaseResult } from './report.ts'

const MODELS: Record<string, string> = { 'wing-compact': 'Compact', 'wing-rack': 'Rack', 'ngc-full': 'Full' }

export type RowStatus = 'Verified' | 'Known issue'

/**
 * A row is Verified when every result that speaks for it passed, and a Known issue when one failed. A skipped or
 * informational result leaves it as it was, as does a fail that names no row.
 */
export function rowStatuses(results: readonly CaseResult[]): Map<string, RowStatus | undefined> {
	const statuses = new Map<string, RowStatus | undefined>()
	for (const r of results) {
		for (const row of r.docRows ?? []) {
			const now = statuses.has(row) ? statuses.get(row) : 'Verified'
			if (r.outcome === 'fail') statuses.set(row, 'Known issue')
			else if (r.outcome === 'skip') statuses.set(row, now === 'Known issue' ? now : undefined)
			else statuses.set(row, now)
		}
	}
	return statuses
}

const cells = (line: string): string[] =>
	line
		.trim()
		.replace(/^\||\|$/g, '')
		.split('|')
		.map((c) => c.trim())

function renderTable(rows: string[][]): string[] {
	const widths = rows[0].map((_, i) => Math.max(...rows.filter((_r, n) => n !== 1).map((r) => r[i].length)))
	return rows.map((r, n) =>
		n === 1
			? `| ${widths.map((w) => '-'.repeat(w)).join(' | ')} |`
			: `| ${r.map((c, i) => c.padEnd(widths[i])).join(' | ')} |`,
	)
}

const newer = (a: string, b: string): boolean => {
	const pa = a.split('.').map(Number)
	const pb = b.split('.').map(Number)
	for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
		if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) > (pb[i] ?? 0)
	}
	return false
}

/**
 * Sets the Status of the feedback rows the guided results speak for, adds the console model to Tested consoles and
 * raises Latest firmware. Only the `## Feedbacks` tables change; a changed table is realigned.
 * @returns the new text and one line per changed row
 */
export function updateVerificationDoc(
	text: string,
	results: readonly CaseResult[],
	desk: { model: string; firmware: string },
	today: string,
): { text: string; changes: string[] } {
	const statuses = rowStatuses(results)
	const model = MODELS[desk.model] ?? desk.model
	const lines = text.split('\n')
	const changes: string[] = []
	let inFeedbacks = false
	for (let i = 0; i < lines.length; i++) {
		if (lines[i].startsWith('## ')) inFeedbacks = lines[i] === '## Feedbacks'
		if (!inFeedbacks || !lines[i].startsWith('|') || !lines[i + 1]?.startsWith('| -')) continue
		const start = i
		const table: string[][] = []
		while (lines[i]?.startsWith('|')) table.push(cells(lines[i++]))
		let changed = false
		for (const row of table.slice(2)) {
			const status = statuses.get(`${row[0]} | ${row[1]}`)
			if (!status) continue
			const before = row.join(' | ')
			row[2] = status
			const tested = row[3] === '' ? [] : row[3].split('/').map((m) => m.trim())
			if (!tested.includes(model)) row[3] = [...tested, model].join('/')
			if (row[4] === '' || row[4] === 'unknown' || newer(desk.firmware, row[4])) row[4] = desk.firmware
			if (row.join(' | ') !== before) {
				changes.push(`${row[0]}${row[1] ? ` (${row[1]})` : ''}: ${status}`)
				changed = true
			}
		}
		if (changed) lines.splice(start, table.length, ...renderTable(table))
		i = start + table.length - 1
	}
	if (changes.length > 0) {
		const stamp = lines.findIndex((l) => l.includes('Last updated: '))
		if (stamp >= 0) lines[stamp] = lines[stamp].replace(/Last updated: \d{4}-\d{2}-\d{2}/, `Last updated: ${today}`)
	}
	return { text: lines.join('\n'), changes }
}
