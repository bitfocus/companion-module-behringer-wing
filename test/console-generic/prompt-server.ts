import { createServer, type Server } from 'node:http'
import { createInterface } from 'node:readline'
import type { Readable } from 'node:stream'
import type { Answer } from './checks.ts'

export interface PromptRequest {
	todo: string
	checks: string
	timeoutMs: number
	confirm?: boolean
}

export interface PromptServer {
	port: number
	close(): Promise<void>
}

function answerOf(line: string, confirm: boolean): Answer {
	const word = line.trim().toLowerCase()
	if (confirm) return word === 'y' || word === 'yes' ? 'done' : 'skip'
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
	lines.on('line', (line) => waiting.shift()?.(line))
	const ask = async (request: PromptRequest): Promise<Answer> => {
		write(
			`\n  → ${request.todo}\n    checks: ${request.checks}\n    ${request.confirm ? 'y = yes · anything else = skip' : 'Enter = done · s = skip · g = skip the group'} · ${Math.round(request.timeoutMs / 1000)} s > `,
		)
		return new Promise((resolve) => {
			const timer = setTimeout(() => {
				waiting.splice(waiting.indexOf(take), 1)
				write('(timed out)\n')
				resolve('timeout')
			}, request.timeoutMs)
			const take = (line: string): void => {
				clearTimeout(timer)
				resolve(answerOf(line, request.confirm ?? false))
			}
			waiting.push(take)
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
