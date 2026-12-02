import { generateEslintConfig } from '@companion-module/tools/eslint/config.mjs'

const baseConfig = await generateEslintConfig({
	enableTypescript: true,
})

export default [
	...baseConfig,
	{
		// Test-only dependencies are not part of the published package
		files: ['**/__tests__/**/*', 'test/**/*', 'vitest.config.mjs'],
		rules: {
			'n/no-unpublished-import': 'off',
		},
	},
]
