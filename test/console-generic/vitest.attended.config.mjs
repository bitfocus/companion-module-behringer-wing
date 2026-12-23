import { defineConfig } from 'vitest/config'

// A person at the console answers the prompts in this terminal; the unattended run has no such setup.
export default defineConfig({
	test: {
		name: 'console-attended',
		root: new URL('../..', import.meta.url).pathname,
		include: ['test/console-generic/attended.check.ts'],
		globalSetup: ['test/console-generic/attended.global-setup.ts'],
		fileParallelism: false,
		maxWorkers: 1,
		testTimeout: 60 * 60_000,
		hookTimeout: 60_000,
		disableConsoleIntercept: true,
		reporters: [{}],
	},
})
