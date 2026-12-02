import readline from 'node:readline'
import { MODELS, readStateFile, startEmulator, type Emulator } from './src/index.ts'
import { complete } from './src/repl/complete.ts'
import { parseFlags, type Flags } from './src/repl/flags.ts'
import { createSession } from './src/repl/session.ts'

async function main(): Promise<void> {
	let flags: Flags
	let emulator: Emulator
	try {
		flags = parseFlags(process.argv.slice(2))
		emulator = await startEmulator({
			model: flags.model,
			host: flags.host,
			port: flags.port,
			nativePort: flags.nativePort,
			...(flags.stateFile !== undefined && { state: readStateFile(flags.stateFile) }),
		})
	} catch (error) {
		console.error((error as Error).message)
		console.error(
			`Usage: yarn emulator [--model ${MODELS.join('|')}] [--state <file>] [--host <ip>] [--port <n>] [--native-port <n>]`,
		)
		process.exitCode = 1
		return
	}

	const rl = readline.createInterface({
		input: process.stdin,
		output: process.stdout,
		prompt: 'wing> ',
		completer: (line: string) => complete(line, (path) => emulator.children(path)),
	})

	// While a command runs the prompt is not on screen, so its output and live lines print plainly.
	let running = false
	const print = (line: string): void => {
		if (running || !process.stdout.isTTY) {
			process.stdout.write(`${line}\n`)
			return
		}
		readline.clearLine(process.stdout, 0)
		readline.cursorTo(process.stdout, 0)
		process.stdout.write(`${line}\n`)
		rl.prompt(true)
	}

	const session = createSession(emulator, print)

	rl.on('line', (line) => {
		running = true
		const result = session.run(line)
		running = false
		if (result === 'quit') rl.close()
		else rl.prompt()
	})
	rl.on('SIGINT', () => rl.close())
	rl.on('close', () => {
		session.dispose()
		void emulator.stop()
	})

	const { host, port, nativePort } = emulator.status()
	console.log(
		`WING Emulator (${flags.model}) listening on ${host}:${port}, meters on TCP ${nativePort}. Type help for the commands.`,
	)
	rl.prompt()
}

await main()
