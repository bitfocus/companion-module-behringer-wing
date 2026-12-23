import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import type { Protocol } from '../../src/config.ts'
import type { RestoreOutcome, Snapshot } from './snapshot.ts'

export type Outcome = 'pass' | 'fail' | 'skip' | 'info'

export interface CaseResult {
	case: string
	group: 'action' | 'open-check' | 'feedback' | 'guided'
	tier: string
	action?: string
	path?: string
	expected?: string
	actual?: string
	outcome: Outcome
	note?: string
	unrestored?: string[]
	/** Rows of docs/console-verification.md this result speaks for, as `Feedback | Variant`. */
	docRows?: string[]
}

export function appendResult(file: string, result: CaseResult): void {
	appendFileSync(file, `${JSON.stringify(result)}\n`)
}

export function readResults(file: string): CaseResult[] {
	if (!existsSync(file)) return []
	return readFileSync(file, 'utf8')
		.split('\n')
		.filter((l) => l.trim() !== '')
		.map((l) => JSON.parse(l) as CaseResult)
}

const cell = (s: string | undefined): string => (s ?? '').replace(/\|/g, '\\|').replace(/\n/g, ' ')

export function writeReport(
	base: string,
	snapshot: Snapshot,
	protocol: Protocol,
	results: CaseResult[],
	restore: RestoreOutcome | undefined,
	docChanges: readonly string[] = [],
): void {
	const counts = results.reduce<Record<string, number>>(
		(acc, r) => ({ ...acc, [r.outcome]: (acc[r.outcome] ?? 0) + 1 }),
		{},
	)
	const lines = [
		`# Console run ${snapshot.takenAt}`,
		'',
		`Console: ${snapshot.identity.name} (${snapshot.identity.model}), firmware ${snapshot.identity.firmware}, at ${snapshot.host}.`,
		'',
		`Protocol: the module ran on ${protocol === 'native' ? 'the native protocol (TCP 2222)' : 'OSC (UDP 2223)'}; readback and the runner's own client used OSC.`,
		'',
		`Results: ${Object.entries(counts)
			.map(([k, v]) => `${v} ${k}`)
			.join(', ')}.`,
		'',
		'## Restore',
		'',
		restore === undefined
			? 'The final restore did not run.'
			: restore.ok
				? `Every snapshot path read back as before (${restore.setsSent} sets sent).`
				: `NOT RESTORED: ${restore.unrestored.map((u) => `${u.path} (want ${u.expected}, got ${u.actual})`).join('; ')}`,
		'',
		...(docChanges.length > 0 ? ['## docs/console-verification.md', '', ...docChanges.map((c) => `- ${c}`), ''] : []),
		'## Cases',
		'',
		'| Case | Action | Path | Expected | Actual | Result | Note |',
		'| --- | --- | --- | --- | --- | --- | --- |',
		...results.map(
			(r) =>
				`| ${cell(r.case)} | ${cell(r.action)} | ${cell(r.path)} | ${cell(r.expected)} | ${cell(r.actual)} | ${r.outcome} | ${cell(
					[r.note, r.unrestored?.length ? `not restored: ${r.unrestored.join(', ')}` : undefined]
						.filter(Boolean)
						.join('; '),
				)} |`,
		),
		'',
	]
	writeFileSync(`${base}.md`, lines.join('\n'))
	writeFileSync(
		`${base}.json`,
		JSON.stringify(
			{ console: snapshot.identity, host: snapshot.host, protocol, startedAt: snapshot.takenAt, restore, results },
			null,
			'\t',
		),
	)
}
