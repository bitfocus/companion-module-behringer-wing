import { feedbackCases } from './feedback-cases.ts'
import { consoleCase, RUNNER_SOURCES, sourceFor } from './feedback-run.ts'
import { registerCases } from './harness.ts'

registerCases(
	feedbackCases()
		.filter((c) => sourceFor(c, RUNNER_SOURCES) !== undefined)
		.map((c) => consoleCase(c)),
)
