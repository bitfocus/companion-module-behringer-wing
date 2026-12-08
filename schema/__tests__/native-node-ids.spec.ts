import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { nodeIdsSource, PROBE_PATH, TRIAL_PATHS } from '../native-node-ids.ts'

const committed = readFileSync(new URL('../../src/native/node-ids.ts', import.meta.url), 'utf8')

function propmap(ids: Map<string, number>): string {
	return [...ids].map(([fullname, id]) => JSON.stringify({ id, name: 'x', type: 'integer', fullname })).join('\n')
}

it('writes the committed table from the ids in the committed table', () => {
	const ids = new Map([...committed.matchAll(/'([^']+)', (-?\d+)\]/g)].map(([, path, id]) => [path, Number(id)]))
	const probe = /path: '([^']+)', id: (-?\d+)/.exec(committed)!
	ids.set(probe[1], Number(probe[2]))
	ids.set('/ch/1/$fdr', 1)

	expect(nodeIdsSource(propmap(ids), '1.0.6')).toBe(committed)
})

it('fails on a path missing from propmap.jsonl', () => {
	const ids = new Map([...TRIAL_PATHS, PROBE_PATH].map((path, i) => [path, i]))
	ids.delete('/ch/7/fdr')
	expect(() => nodeIdsSource(propmap(ids), '1.0.6')).toThrow('propmap.jsonl has no /ch/7/fdr')
})
