import { writeFileSync } from 'node:fs'
import { test } from 'vitest'
import { plansPerModel } from './models.ts'
import { readLedger, readRuns, renderTable, TABLE_FILE } from './results.ts'

test('rebuild the generated verification table', async () => {
	writeFileSync(TABLE_FILE, renderTable({ plans: await plansPerModel(), ledger: readLedger(), runs: readRuns() }))
	process.stdout.write(`Wrote ${TABLE_FILE}\n`)
}, 60_000)
