import { existsSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { guidedCases } from './guided-cases.ts'
import { runGuidedCase, type Desk } from './guided.ts'
import { registerCases, type CaseContext, type ConsoleCase } from './harness.ts'
import { consoleRunsRoot } from './snapshot.ts'
import { text } from './wing-client.ts'

export const SKIP_FILE = join(consoleRunsRoot(), 'guided-skip')

function deskAt(ctx: CaseContext): Desk {
	return {
		act: (_step, phase, prompt) => {
			console.log(`\n    >>> ${phase === 'ready' ? 'First: ' : ''}${prompt}`)
			console.log(`        (waiting for the module; to skip this case: touch ${SKIP_FILE})`)
		},
		read: async (path) => text(await ctx.client.get(path).catch(() => undefined)),
		set: (path, arg) => ctx.client.set(path, arg),
		skipRequested: () => {
			if (!existsSync(SKIP_FILE)) return false
			rmSync(SKIP_FILE, { force: true })
			return true
		},
	}
}

const cases: ConsoleCase[] = guidedCases().map((c) => ({
	name: c.name,
	tier: 'guided',
	group: 'guided',
	skip: c.skip,
	sandbox: c.sandbox,
	moduleSets: [],
	docRows: c.rows,
	run: async (ctx) => {
		rmSync(SKIP_FILE, { force: true })
		const m = await ctx.startModule()
		await runGuidedCase(c, m, deskAt(ctx), (r) => ctx.record(r))
	},
}))

registerCases(cases)
