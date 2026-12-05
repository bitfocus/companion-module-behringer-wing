// Writes Live Run results into docs/console-verification.md. Only rows a run covered change; the rest of the file stays
// byte for byte, apart from the column alignment of a table that gained or changed a row.

import { compareVersions, MODEL_LABELS, type ConsoleModel } from './console.ts'
import type { Category } from './definitions.ts'
import { overrideOf } from './overrides.ts'
import type { CaseResult } from './run.ts'

export interface DocOutcome {
	category: Category
	/** The action's name, as the table's first column has it. */
	action: string
	variant: string
	status: 'pass' | 'fail'
}

export interface DocChange {
	kind: 'updated' | 'added'
	category: string
	action: string
	variant: string
	status: string
}

export interface DocRow {
	category: string
	action: string
	variant: string
}

export const CATEGORY_HEADINGS: Record<Category, string> = {
	common: 'Common',
	osc: 'OSC',
	channel: 'Channel',
	bus: 'Bus',
	aux: 'Aux',
	main: 'Main',
	matrix: 'Matrix',
	usbplayer: 'USB Player',
	cards: 'Cards',
	config: 'Configuration',
	control: 'Control',
	io: 'IO',
	fx: 'FX',
}

const STRIP_KINDS: [RegExp, string][] = [
	[/^\/ch\//, 'Channel'],
	[/^\/aux\//, 'Aux'],
	[/^\/bus\//, 'Bus'],
	[/^\/mtx\//, 'Matrix'],
	[/^\/main\//, 'Main'],
	[/^\/dca\//, 'DCA'],
	[/^\/mgrp\//, 'Mute group'],
]

const stripKind = (value: unknown): string | undefined =>
	typeof value === 'string' ? STRIP_KINDS.find(([pattern]) => pattern.test(value))?.[1] : undefined

/** The strip kind, the send, and the fade an action ran with, in the words the table uses for its variants. */
export function docVariant(actionId: string, options: Record<string, unknown>): string {
	const parts: string[] = []
	const source = stripKind(options.src)
	const destination = stripKind(options.dest)
	if (source && destination) parts.push(`${source} to ${destination.toLowerCase()}`)
	else {
		const strip = stripKind(options.sel) ?? stripKind(options.channel)
		if (strip) parts.push(strip)
	}
	if ('fadeDuration' in options) parts.push(Number(options.fadeDuration) > 0 ? 'with fade' : 'no fade')
	const generated = parts.join(', ')
	return overrideOf(actionId).docVariants?.[generated] ?? generated
}

/** One outcome per table row a run covered; unverified cases leave their rows alone, and a failure outweighs a pass. */
export function docOutcomes(results: CaseResult[]): DocOutcome[] {
	const outcomes = new Map<string, DocOutcome>()
	for (const result of results) {
		if (result.status === 'unverified') continue
		for (const action of result.actions) {
			const outcome: DocOutcome = {
				category: result.category,
				action: action.name,
				variant: docVariant(action.actionId, action.options),
				status: result.status,
			}
			const key = `${outcome.category}|${outcome.action}|${outcome.variant}`
			if (outcomes.get(key)?.status !== 'fail') outcomes.set(key, outcome)
		}
	}
	return [...outcomes.values()]
}

interface Table {
	heading: string
	/** Line index of the header row; the rows run to `end`, exclusive. */
	start: number
	end: number
	header: string[]
	rows: string[][]
	changed: boolean
}

const cellsOf = (line: string): string[] =>
	line
		.trim()
		.replace(/^\|/, '')
		.replace(/\|$/, '')
		.split('|')
		.map((c) => c.trim())

function readTables(lines: string[], section: string): { tables: Table[]; sectionEnd: number } {
	const tables: Table[] = []
	const sectionStart = lines.indexOf(section)
	let sectionEnd = lines.length
	for (let i = sectionStart + 1; i < lines.length; i++) {
		const line = lines[i]
		if (line.startsWith('## ')) {
			sectionEnd = i
			break
		}
		if (!line.startsWith('### ')) continue
		let start = i + 1
		while (start < lines.length && !lines[start].startsWith('|')) start++
		let end = start
		while (end < lines.length && lines[end].startsWith('|')) end++
		tables.push({
			heading: line.slice(4).trim(),
			start,
			end,
			header: cellsOf(lines[start]),
			rows: lines.slice(start + 2, end).map(cellsOf),
			changed: false,
		})
		i = end - 1
	}
	return { tables, sectionEnd }
}

function renderTable(table: Table): string[] {
	const all = [table.header, ...table.rows]
	const widths = table.header.map((_, column) => Math.max(3, ...all.map((row) => (row[column] ?? '').length)))
	const line = (cells: string[]): string => `| ${widths.map((w, i) => (cells[i] ?? '').padEnd(w)).join(' | ')} |`
	return [line(table.header), `| ${widths.map((w) => '-'.repeat(w)).join(' | ')} |`, ...table.rows.map(line)]
}

const sameText = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase()

function addConsole(cell: string, model: string): string {
	const listed = cell
		.split(',')
		.map((c) => c.trim())
		.filter((c) => c !== '')
	return listed.includes(model) ? cell : [...listed, model].join(', ')
}

function raiseFirmware(cell: string, firmware: string): string {
	if (!/^\d/.test(cell.trim())) return firmware
	return compareVersions(firmware, cell) > 0 ? firmware : cell
}

const COLUMNS = { action: 0, variant: 1, status: 2, consoles: 3, firmware: 4 }

export function updateVerificationDoc(
	markdown: string,
	outcomes: DocOutcome[],
	console: { model: ConsoleModel; firmware: string },
): { markdown: string; changes: DocChange[]; unmatched: DocRow[] } {
	if (outcomes.length === 0) return { markdown, changes: [], unmatched: [] }
	const lines = markdown.split('\n')
	const { tables, sectionEnd } = readTables(lines, '## Actions')
	const model = MODEL_LABELS[console.model]
	const changes: DocChange[] = []
	const newTables: Table[] = []
	const matched = new Set<string[]>()

	for (const outcome of outcomes) {
		const heading = CATEGORY_HEADINGS[outcome.category]
		let table = [...tables, ...newTables].find((t) => t.heading === heading)
		if (!table) {
			table = {
				heading,
				start: -1,
				end: -1,
				header: ['Action', 'Variant', 'Status', 'Tested consoles', 'Latest firmware'],
				rows: [],
				changed: true,
			}
			newTables.push(table)
		}
		const ofAction = table.rows.filter((row) => row[COLUMNS.action] === outcome.action)
		let row =
			ofAction.find((r) => sameText(r[COLUMNS.variant] ?? '', outcome.variant)) ??
			(ofAction.length === 1 && ofAction[0][COLUMNS.variant] === '' ? ofAction[0] : undefined)
		const status = outcome.status === 'pass' ? 'Verified' : 'Known issue'
		if (row) {
			changes.push({
				kind: 'updated',
				category: heading,
				action: outcome.action,
				variant: row[COLUMNS.variant],
				status,
			})
		} else {
			row = [outcome.action, outcome.variant, 'Not verified', '', '']
			const last = ofAction.at(-1)
			table.rows.splice(last ? table.rows.indexOf(last) + 1 : table.rows.length, 0, row)
			changes.push({ kind: 'added', category: heading, action: outcome.action, variant: outcome.variant, status })
		}
		const isNew = row[COLUMNS.status] === 'Not verified' && row[COLUMNS.consoles] === ''
		row[COLUMNS.status] = status
		if (outcome.status === 'pass' || isNew) {
			row[COLUMNS.consoles] = addConsole(row[COLUMNS.consoles] ?? '', model)
			row[COLUMNS.firmware] = raiseFirmware(row[COLUMNS.firmware] ?? '', console.firmware)
		}
		matched.add(row)
		table.changed = true
	}

	const unmatched: DocRow[] = []
	for (const table of [...tables, ...newTables]) {
		const covered = new Set(
			outcomes.filter((o) => CATEGORY_HEADINGS[o.category] === table.heading).map((o) => o.action),
		)
		for (const row of table.rows) {
			if (covered.has(row[COLUMNS.action]) && !matched.has(row)) {
				unmatched.push({ category: table.heading, action: row[COLUMNS.action], variant: row[COLUMNS.variant] })
			}
		}
	}

	// Back to front, so the line numbers of the tables still to come stay right.
	const insert = newTables.flatMap((table) => [`### ${table.heading}`, '', ...renderTable(table), ''])
	if (insert.length > 0) lines.splice(sectionEnd, 0, ...insert)
	for (const table of [...tables].reverse()) {
		if (table.changed) lines.splice(table.start, table.end - table.start, ...renderTable(table))
	}
	return { markdown: lines.join('\n'), changes, unmatched }
}
