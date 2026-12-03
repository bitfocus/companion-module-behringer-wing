import { writeFileSync } from 'node:fs'
import type { Emulator } from '../index.ts'
import { createFilter, formatEntry, formatStatus } from './format.ts'
import type { ControlOutcome } from '../index.ts'
import { controlLabel, parseCommand, type Command } from './parse.ts'

export interface Session {
	/** Runs one typed line; returns `quit` when the caller should stop the Emulator and exit. */
	run(line: string): 'quit' | undefined
	/** Stops the live print. */
	dispose(): void
}

const HELP = [
	'get <path>                    the value as ascii text plus the raw value',
	'set <path> <value>            a change at the console surface, typed as ascii text (-6.0, -oo, 1, an enum name)',
	'ls [node]                     the children of a node, or the top level',
	'reset                         every value back to the startup state',
	'save <file>                   the values that differ from the baseline, as a state file for --state',
	'log <glob>                    live-print only matching addresses; * matches anything, ? one character',
	'log all                       live-print everything, including /?, /*S and meter renewals',
	'log show [n]                  reprint the last n matching log entries (default 50)',
	'meter <strip> <n> <dB>        meter levels of one strip (ch, aux, bus, main, mtx, dca, fx, mon, rta); -oo is silence',
	'meter <strip> <n> <word> <v>  one meter word, e.g. meter ch 1 gateLed 1',
	'meter noise on|off            levels jitter by up to 3 dB in each packet',
	'press <control>               a console-side press of a Custom Control button: /$ctl/user/U1/1/bu or U1/1/bu',
	'release <control>             a console-side release',
	'tap <control>                 a press, then a release',
	'turn <control> <±n>           turns a Custom Control encoder by n steps, e.g. turn 3/2/enc -1',
	'pause / resume                stop and restart the live print; logging goes on',
	'clear                         empty the log',
	'status                        model, bind address, Subscription holder, native port and clients, and meter reports',
	'help / quit',
]

/** The REPL's commands and live print over the Emulator's public calls. `print` writes one line to the terminal. */
export function createSession(emulator: Emulator, print: (line: string) => void, now = Date.now): Session {
	let show = createFilter()
	let paused = false

	const unsubscribe = emulator.onLog((entry) => {
		if (!paused && show(entry.address)) print(formatEntry(entry))
	})

	const execute = (command: Command): void => {
		switch (command.name) {
			case 'get': {
				if (emulator.children(command.path)) {
					print(`${command.path} is a node; ls ${command.path} lists it`)
					return
				}
				const reading = tryRead(() => emulator.get(command.path))
				if (reading) print(`${reading.ascii}  (raw ${Number(reading.raw.toPrecision(6))})`)
				return
			}
			case 'set': {
				const outcome = tryRead(() => emulator.edit(command.path, command.value))
				if (outcome) {
					print(`${command.path} = ${outcome.ascii}${outcome.problem === 'clamped' ? ' (clamped into range)' : ''}`)
				}
				return
			}
			case 'ls':
				list(command.path)
				return
			case 'reset':
				emulator.reset()
				print('Values are back at the startup state')
				return
			case 'save': {
				const state = emulator.state()
				try {
					writeFileSync(command.file, `${JSON.stringify(state, null, '\t')}\n`)
					print(`Saved ${Object.keys(state).length} values to ${command.file}`)
				} catch (error) {
					print(`Cannot save ${command.file}: ${(error as Error).message}`)
				}
				return
			}
			case 'log':
				show = createFilter(command.filter)
				print(command.filter === 'all' ? 'Live print shows every message' : `Live print shows ${command.filter}`)
				return
			case 'log show': {
				const lines = emulator.log.filter((entry) => show(entry.address)).slice(-command.count)
				if (lines.length === 0) print('No messages')
				for (const entry of lines) print(formatEntry(entry))
				return
			}
			case 'meter': {
				const { strip, index, values } = command
				const done = tryRead(() => {
					emulator.setMeter(strip, index, values)
					return true
				})
				if (!done) return
				if (typeof values === 'number') print(`${strip} ${index} meters at ${formatDb(values)}`)
				else for (const [word, value] of Object.entries(values)) print(`${strip} ${index} ${word} = ${formatDb(value)}`)
				return
			}
			case 'meter noise':
				emulator.meterNoise(command.on)
				print(`Meter noise ${command.on ? 'on' : 'off'}`)
				return
			case 'press':
			case 'release':
			case 'tap': {
				const { name, control } = command
				const actions = name === 'tap' ? (['press', 'release'] as const) : [name]
				for (const action of actions) {
					const outcome = tryRead(() => emulator[action](control))
					if (!outcome) return
					print(formatOutcome(control, outcome))
				}
				return
			}
			case 'turn': {
				const outcome = tryRead(() => emulator.turn(command.control, command.delta))
				if (outcome) print(formatOutcome(command.control, outcome))
				return
			}
			case 'pause':
				paused = true
				print('Live print paused')
				return
			case 'resume':
				paused = false
				print('Live print resumed')
				return
			case 'clear':
				emulator.clearLog()
				print('Log cleared')
				return
			case 'status':
				formatStatus(emulator.status(), now()).forEach((line) => print(line))
				return
			case 'help':
				HELP.forEach((line) => print(line))
				return
			case 'error':
				print(command.message)
				return
			case 'quit':
			case 'none':
				return
		}
	}

	/** Prints the reason instead of throwing, so a typo never ends the REPL. */
	const tryRead = <T>(read: () => T): T | undefined => {
		try {
			return read()
		} catch (error) {
			print((error as Error).message)
			return undefined
		}
	}

	const list = (path: string): void => {
		const names = emulator.children(path)
		if (!names) {
			const isLeaf = tryRead(() => emulator.get(path))
			if (isLeaf) print(`${path} is a parameter; get ${path} reads it`)
			return
		}
		const base = path === '/' ? '' : path
		const width = Math.max(...names.map((name) => name.length))
		for (const name of names) {
			const child = `${base}/${name}`
			print(emulator.children(child) ? `${name}/` : `${name.padEnd(width)}  ${emulator.get(child).ascii}`)
		}
	}

	return {
		run: (line) => {
			const command = parseCommand(line)
			execute(command)
			return command.name === 'quit' ? 'quit' : undefined
		},
		dispose: unsubscribe,
	}
}

function formatOutcome(control: string, outcome: ControlOutcome): string {
	const label = controlLabel(control)
	if (outcome.value === undefined) return `${label}: nothing sent (${outcome.skipped})`
	return `${label} val = ${outcome.value}${outcome.problem === 'clamped' ? ' (clamped into range)' : ''}`
}

function formatDb(value: number): string {
	return value === -Infinity ? '-oo' : String(value)
}
