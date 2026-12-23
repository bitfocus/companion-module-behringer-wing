export type Outcome = 'pass' | 'fail' | 'skip' | 'consent' | 'attended' | 'warn' | 'info'

export interface Line {
	outcome: Outcome
	/** Fixed-width columns: class id, kind, path, action. */
	cells: string[]
	/** A short value and a time, right of the cells. */
	tail?: string
	want?: string
	got?: string
	note?: string
	/** A detail under the line before it, not a check of its own. */
	sub?: boolean
}

const SYMBOL: Record<Outcome, string> = {
	pass: '✓',
	fail: '✗',
	skip: '–',
	consent: '–',
	attended: '–',
	warn: '▲',
	info: '·',
}

const WIDTHS = [4, 18, 22, 26]
const RULE_WIDTH = 96

export interface Out {
	write(text: string): void
}

export interface Reporter {
	header(lines: string[]): void
	section(title: string, size: number): void
	line(line: Line): void
	text(text: string): void
	readonly done: number
}

function colour(tty: boolean, outcome: Outcome, text: string): string {
	if (!tty) return text
	const code = outcome === 'pass' ? 32 : outcome === 'fail' ? 31 : outcome === 'warn' ? 33 : 90
	return `\u001b[${code}m${text}\u001b[0m`
}

export function createReporter(out: Out, total: number, tty = false): Reporter {
	let done = 0
	return {
		header: (lines) => out.write(lines.join('\n') + '\n'),
		section: (title, size) => {
			const counter = `[${String(done + size).padStart(String(total).length)}/${total}]`
			out.write(`\n${title.padEnd(RULE_WIDTH - counter.length)}${counter}\n`)
		},
		line: (line) => {
			if (!line.sub && line.outcome !== 'info' && line.outcome !== 'warn') done++
			const cells = line.cells.map((c, i) => (i < WIDTHS.length && i < line.cells.length - 1 ? c.padEnd(WIDTHS[i]) : c))
			const body = [cells.join(' '), line.tail].filter(Boolean).join('  ')
			out.write(
				`${line.sub ? '      ' : '  '}${colour(tty, line.outcome, SYMBOL[line.outcome])} ${body}${line.note ? `  ${line.note}` : ''}\n`,
			)
			if (line.want !== undefined || line.got !== undefined) {
				out.write(`        want ${line.want ?? '?'}   got ${line.got ?? '(no answer)'}\n`)
			}
		},
		text: (text) => out.write(text + '\n'),
		get done() {
			return done
		},
	}
}

export function rule(): string {
	return '─'.repeat(RULE_WIDTH)
}

export function ms(value: number): string {
	return value >= 1000 ? `${(value / 1000).toFixed(2)} s` : `${Math.round(value)} ms`
}
