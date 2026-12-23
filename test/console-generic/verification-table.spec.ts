import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import { plansPerModel } from './models.ts'
import { readLedger, readRuns, renderTable, TABLE_FILE } from './results.ts'

test('the generated verification table matches the ledger and the definitions; run yarn console:record', async () => {
	const table = renderTable({ plans: await plansPerModel(), ledger: readLedger(), runs: readRuns() })
	expect(readFileSync(TABLE_FILE, 'utf8')).toBe(table)
}, 60_000)
