import { createServer, type Server } from 'node:http'
import { createInterface } from 'node:readline'
import type { Readable } from 'node:stream'
import type { Answer, Confirm } from './checks.ts'

export interface PromptRequest {
	todo: string
	checks: string
	timeoutMs: number
	confirm?: Confirm
}

export interface PromptServer {
	port: number
	close(): Promise<void>
}

export function answerOf(line: string, confirm?: Confirm): Answer {
	if (typeof confirm === 'object') return line.trim() === confirm.typed ? 'done' : 'skip'
	const word = line.trim().toLowerCase()
	if (confirm === 'y') return word === 'y' || word === 'yes' ? 'done' : 'skip'
	if (word === 's') return 'skip'
	if (word === 'g') return 'skip-group'
	return 'done'
}

/**
 * Asks the person at the terminal, for the test worker that runs the attended checks: a worker has no stdin of its
 * own, so the prompts go through this server in the main process.
 */
export async function openPromptServer(input: Readable, write: (text: string) => void): Promise<PromptServer> {
	const lines = createInterface({ input })
	const waiting: ((line: string) => void)[] = []
	// Piped answers arrive before their prompts, so they wait in turn; at a terminal a line typed early is dropped,
	// so that no keystroke meant for an earlier prompt answers a later one.
	const piped = (input as { isTTY?: boolean }).isTTY !== true
	const early: string[] = []
	lines.on('line', (line) => {
		const take = waiting.shift()
		if (take) take(line)
		else if (piped) early.push(line)
	})
	const ask = async (request: PromptRequest): Promise<Answer> => {
		const keys =
			typeof request.confirm === 'object'
				? `type ${request.confirm.typed} to go ahead · anything else = skip`
				: request.confirm === 'y'
					? 'y = yes · anything else = skip'
					: 'Enter = done · s = skip · g = skip the group'
		const warning = typeof request.confirm === 'object' ? '\n  !! THIS DELETES DATA ON THE CONSOLE' : ''
		write(
			`\n${warning}\n  → ${request.todo}\n    checks: ${request.checks}\n    ${keys} · ${Math.round(request.timeoutMs / 1000)} s > `,
		)
		return new Promise((resolve) => {
			const timer = setTimeout(() => {
				waiting.splice(waiting.indexOf(take), 1)
				write('(timed out)\n')
				resolve('timeout')
			}, request.timeoutMs)
			const take = (line: string): void => {
				clearTimeout(timer)
				resolve(answerOf(line, request.confirm))
			}
			const next = early.shift()
			if (next !== undefined) {
				write(`${next}\n`)
				take(next)
			} else waiting.push(take)
		})
	}
	const server: Server = createServer((req, res) => {
		let body = ''
		req.on('data', (chunk: Buffer) => (body += chunk.toString()))
		req.on('end', () => {
			void ask(JSON.parse(body) as PromptRequest).then((answer) => {
				res.writeHead(200, { 'content-type': 'application/json' })
				res.end(JSON.stringify({ answer }))
			})
		})
	})
	await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
	const address = server.address()
	return {
		port: typeof address === 'object' && address ? address.port : 0,
		close: async () => {
			lines.close()
			await new Promise<void>((resolve) => server.close(() => resolve()))
		},
	}
}

export async function askOver(port: number, request: PromptRequest): Promise<Answer> {
	const response = await fetch(`http://127.0.0.1:${port}/`, { method: 'POST', body: JSON.stringify(request) })
	return ((await response.json()) as { answer: Answer }).answer
}
