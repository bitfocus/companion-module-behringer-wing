import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { feedbackCases } from './feedback-cases.ts'
import type { CaseResult } from './report.ts'
import { updateVerificationDoc } from './verification-doc.ts'

const DOC = `# Console verification

Last updated: 2026-01-01.

## Actions

| Action   | Variant | Status       | Tested consoles | Latest firmware |
| -------- | ------- | ------------ | --------------- | --------------- |
| Set Mute |         | Not verified |                 |                 |

## Feedbacks

| Feedback | Variant          | Status | Tested consoles | Latest firmware |
| -------- | ---------------- | ------ | --------------- | --------------- |
| Mute     | Bus, matrix, DCA | Partly | Compact         | 3.1             |
| Solo     |                  | Partly | Full            | unknown         |
| Talkback |                  | Partly | Compact         | 3.1.1           |
`

const result = (outcome: CaseResult['outcome'], docRows: string[]): CaseResult => ({
	case: 'c',
	group: 'guided',
	tier: 'guided',
	outcome,
	docRows,
})

it('sets passing rows Verified and failing rows Known issue, and leaves skipped rows', () => {
	const { text, changes } = updateVerificationDoc(
		DOC,
		[
			result('pass', ['Mute | Bus, matrix, DCA', 'Set Mute | ']),
			result('fail', ['Solo | ']),
			result('pass', ['Talkback | ']),
			result('skip', ['Talkback | ']),
		],
		{ model: 'wing-compact', firmware: '3.1.1' },
		'2026-12-07',
	)

	expect(changes).toEqual(['Mute (Bus, matrix, DCA): Verified', 'Solo: Known issue'])
	expect(text).toContain('Last updated: 2026-12-07.')
	expect(text).toContain('| Set Mute |         | Not verified |                 |                 |')
	expect(text).toContain(`| Feedback | Variant          | Status      | Tested consoles | Latest firmware |
| -------- | ---------------- | ----------- | --------------- | --------------- |
| Mute     | Bus, matrix, DCA | Verified    | Compact         | 3.1.1           |
| Solo     |                  | Known issue | Full/Compact    | 3.1.1           |
| Talkback |                  | Partly      | Compact         | 3.1.1           |`)
})

it('changes nothing when no result names a row', () => {
	const { text, changes } = updateVerificationDoc(
		DOC,
		[result('pass', [])],
		{ model: 'wing-compact', firmware: '3.1.1' },
		'2026-12-07',
	)

	expect(changes).toEqual([])
	expect(text).toBe(DOC)
})

it('names only rows that docs/console-verification.md has', () => {
	const rows = [...new Set(feedbackCases().flatMap((c) => [...c.rows, ...c.steps.flatMap((s) => s.rows ?? [])]))]
	const doc = readFileSync(new URL('../../docs/console-verification.md', import.meta.url), 'utf8')

	const { changes } = updateVerificationDoc(
		doc,
		[result('fail', rows)],
		{ model: 'wing-compact', firmware: '99.0.0' },
		'2026-12-07',
	)

	expect(changes).toHaveLength(rows.length)
})
