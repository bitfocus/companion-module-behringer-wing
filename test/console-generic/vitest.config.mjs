import { defineConfig } from 'vitest/config'

// Changes values on a console, so it is not part of `yarn test`: run it with `yarn console:run`.
export default defineConfig({
	test: {
		name: 'console-generic',
		root: new URL('../..', import.meta.url).pathname,
		include: ['test/console-generic/run.check.ts'],
		fileParallelism: false,
		maxWorkers: 1,
		testTimeout: 30 * 60_000,
		hookTimeout: 60_000,
		// The run prints its own report; Vitest's would only repeat it.
		disableConsoleIntercept: true,
		reporters: [{}],
	},
})
