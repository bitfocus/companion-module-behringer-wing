import { defineConfig } from 'vitest/config'
import { drawsGuidedScreen } from './guided-mode.ts'

const screen = drawsGuidedScreen()

// Changes values on a real console, so it is not part of `yarn test`: run it with `yarn test:console`.
export default defineConfig({
	test: {
		name: 'console',
		root: new URL('../..', import.meta.url).pathname,
		include: ['test/console/**/*.check.ts'],
		globalSetup: ['test/console/global-setup.ts'],
		// One module instance at a time: they would take the Subscription from each other.
		fileParallelism: false,
		maxWorkers: 1,
		testTimeout: 60_000,
		// Each case prints what it checks as it runs, straight to the terminal, unless the guided screen owns it: then
		// Vitest prints nothing and drops the worker's console output.
		disableConsoleIntercept: !screen,
		reporters: screen ? [{}] : ['verbose'],
		hookTimeout: 60_000,
	},
})
