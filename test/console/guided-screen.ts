import net from 'node:net'
import { createInterface } from 'node:readline'
import type { Outcome } from './report.ts'

/** What the worker running the cases tells the screen, one JSON object per line. */
export type ScreenEvent =
	| { kind: 'case'; name: string }
	| { kind: 'prompt'; text: string; first: boolean }
	| { kind: 'done'; name: string; outcome: Outcome; reason?: string }

const CTRL_C = '\u0003'
const CLEAR = '\u001b[2J\u001b[H'
const RULE = '─'.repeat(60)
const MARK: Record<Outcome, string> = { pass: 'PASS', fail: 'FAIL', skip: 'SKIP', info: 'INFO' }

export interface GuidedScreen {
	readonly port: number
	stop(): Promise<void>
}

/**
 * Draws the guided run in the main process, which owns the terminal: the finished cases, one line each, and the
 * current prompt. `s` asks the worker to skip the current case. Raw mode turns Ctrl-C into a key, so the screen
 * restores the terminal and raises SIGINT itself, which runs the Sandbox restore.
 */
export async function openGuidedScreen(title: string): Promise<GuidedScreen> {
	const done: string[] = []
	let current: string | undefined
	let prompt: string | undefined
	let skipping = false
	const sockets = new Set<net.Socket>()

	const draw = (): void => {
		const lines = [
			title,
			'',
			...(done.length > 0 ? ['Done', ...done, ''] : []),
			RULE,
			...(current
				? [
						current,
						'',
						`  >>> ${prompt ?? 'Waiting for the module to start…'}`,
						'',
						skipping ? 'Skipping…' : 'Waiting for the module.  s: skip this case   Ctrl-C: stop and restore',
					]
				: ['Starting…']),
		]
		process.stdout.write(`${CLEAR}${lines.join('\n')}\n`)
	}

	const onEvent = (event: ScreenEvent): void => {
		if (event.kind === 'case') {
			current = event.name
			prompt = undefined
			skipping = false
		} else if (event.kind === 'prompt') {
			prompt = `${event.first ? 'First: ' : ''}${event.text}`
		} else {
			done.push(`  ${MARK[event.outcome]}  ${event.name}${event.reason ? `: ${event.reason}` : ''}`)
			current = undefined
		}
		draw()
	}

	const server = net.createServer((socket) => {
		sockets.add(socket)
		socket.on('close', () => sockets.delete(socket))
		socket.on('error', () => undefined)
		createInterface({ input: socket }).on('line', (line) => onEvent(JSON.parse(line) as ScreenEvent))
	})
	await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))

	const restoreTerminal = (): void => {
		if (process.stdin.isTTY) process.stdin.setRawMode(false)
		process.stdin.pause()
	}
	const onKey = (key: Buffer): void => {
		const text = key.toString()
		if (text === CTRL_C) {
			restoreTerminal()
			process.kill(process.pid, 'SIGINT')
		} else if (text.toLowerCase() === 's' && current && !skipping) {
			skipping = true
			for (const socket of sockets) socket.write('skip\n')
			draw()
		}
	}
	process.stdin.setRawMode(true)
	process.stdin.resume()
	process.stdin.on('data', onKey)
	process.once('exit', restoreTerminal)
	draw()

	return {
		port: (server.address() as net.AddressInfo).port,
		stop: async () => {
			process.stdin.off('data', onKey)
			process.off('exit', restoreTerminal)
			restoreTerminal()
			for (const socket of sockets) socket.destroy()
			await new Promise<void>((resolve) => server.close(() => resolve()))
			process.stdout.write(`${CLEAR}${[title, '', ...done, ''].join('\n')}\n`)
		},
	}
}

/** The worker's end: sends the screen its events and takes skip requests from it. */
export interface ScreenClient {
	send(event: ScreenEvent): void
	/** True once `s` was pressed for the current case; consumes the request. */
	takeSkip(): boolean
	close(): void
}

export async function connectGuidedScreen(port: number): Promise<ScreenClient> {
	const socket = net.createConnection({ host: '127.0.0.1', port })
	await new Promise<void>((resolve, reject) => {
		socket.once('connect', resolve)
		socket.once('error', reject)
	})
	socket.on('error', () => undefined)
	let skip = false
	createInterface({ input: socket }).on('line', (line) => {
		if (line === 'skip') skip = true
	})
	return {
		send: (event) => {
			if (event.kind === 'case') skip = false
			socket.write(`${JSON.stringify(event)}\n`)
		},
		takeSkip: () => {
			const asked = skip
			skip = false
			return asked
		},
		close: () => socket.end(),
	}
}

let connected: ScreenClient | undefined

/** Opens the worker's one connection to the screen; port 0 means the run draws no screen. */
export async function joinGuidedScreen(port: number): Promise<void> {
	if (port !== 0 && !connected) connected = await connectGuidedScreen(port)
}

export function guidedScreen(): ScreenClient | undefined {
	return connected
}
