import { existsSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { feedbackCases } from './feedback-cases.ts'
import { consoleCase, RUNNER_SOURCES, sourceFor, type Person } from './feedback-run.ts'
import { registerCases } from './harness.ts'
import { consoleRunsRoot } from './snapshot.ts'

export const SKIP_FILE = join(consoleRunsRoot(), 'guided-skip')

function person(): Person {
	rmSync(SKIP_FILE, { force: true })
	return {
		act: (_step, phase, prompt) => {
			console.log(`\n    >>> ${phase === 'ready' ? 'First: ' : ''}${prompt}`)
			console.log(`        (waiting for the module; to skip this case: touch ${SKIP_FILE})`)
		},
		skipRequested: () => {
			if (!existsSync(SKIP_FILE)) return false
			rmSync(SKIP_FILE, { force: true })
			return true
		},
	}
}

registerCases(
	feedbackCases()
		.filter((c) => sourceFor(c, RUNNER_SOURCES) === undefined)
		.map((c) => consoleCase(c, person)),
)
