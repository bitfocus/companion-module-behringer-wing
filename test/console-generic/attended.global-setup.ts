import type { TestProject } from 'vitest/node'
import { openPromptServer } from './prompt-server.ts'

declare module 'vitest' {
	export interface ProvidedContext {
		promptPort: number
	}
}

export default async function setup(project: TestProject): Promise<() => Promise<void>> {
	const server = await openPromptServer(process.stdin, (text) => process.stdout.write(text))
	project.provide('promptPort', server.port)
	return async () => server.close()
}
