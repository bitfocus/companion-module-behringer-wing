import { configDefaults, defineConfig } from 'vitest/config'

export default defineConfig({
	test: {
		// Agent worktrees under .claude are full copies of the repository, so their tests would run alongside these.
		exclude: [...configDefaults.exclude, '.claude/**'],
		projects: [
			{
				extends: true,
				test: { name: 'unit', exclude: [...configDefaults.exclude, '.claude/**', 'test/integration/**'] },
			},
			{
				extends: true,
				test: {
					name: 'integration',
					include: ['test/integration/**/*.spec.ts'],
					// Each test and its beforeEach push the module's whole startup burst through real sockets, about 0.5 s of CPU,
					// so parallel runs on one machine stretch them to 10 s and more. `until` still catches hangs in fake time.
					testTimeout: 30_000,
					hookTimeout: 30_000,
				},
			},
			{
				extends: true,
				test: {
					name: 'integration-native',
					include: ['test/integration/**/*.spec.ts'],
					exclude: [
						...configDefaults.exclude,
						'.claude/**',
						'test/integration/native*.spec.ts',
						'test/integration/node-map-cache.spec.ts',
					],
					env: { WING_SUITE_PROTOCOL: 'native' },
					testTimeout: 30_000,
					hookTimeout: 30_000,
				},
			},
		],
	},
})
