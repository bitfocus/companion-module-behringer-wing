// Lets plain Node run the module's sources in-process: they import `./x.js` for files that exist only as `.ts`, and use
// enums and parameter properties, which Node's type stripping rejects. TypeScript transpiles them instead.

import { existsSync, readFileSync } from 'node:fs'
// eslint-disable-next-line n/no-unsupported-features/node-builtins -- synchronous hooks are release candidate in Node 26
import { registerHooks } from 'node:module'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'

registerHooks({
	resolve(specifier, context, nextResolve) {
		if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.startsWith('file:')) {
			const asTs = new URL(specifier.replace(/\.js$/, '.ts'), context.parentURL)
			if (!existsSync(new URL(specifier, context.parentURL)) && existsSync(asTs)) {
				return nextResolve(asTs.href, context)
			}
		}
		return nextResolve(specifier, context)
	},
	load(url, context, nextLoad) {
		if (!url.startsWith('file:') || !url.endsWith('.ts') || url.includes('/node_modules/')) {
			return nextLoad(url, context)
		}
		const source = readFileSync(fileURLToPath(url), 'utf8')
		const { outputText } = ts.transpileModule(source, {
			fileName: fileURLToPath(url),
			compilerOptions: {
				module: ts.ModuleKind.ESNext,
				target: ts.ScriptTarget.ES2024,
				verbatimModuleSyntax: true,
				rewriteRelativeImportExtensions: false,
				sourceMap: false,
				inlineSourceMap: true,
			},
		})
		return { format: 'module', source: outputText, shortCircuit: true }
	},
})
