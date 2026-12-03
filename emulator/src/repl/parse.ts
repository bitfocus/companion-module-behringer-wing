import { METER_STRIPS, type MeterStrip } from '../meters.ts'

export type Command =
	| { name: 'get'; path: string }
	| { name: 'set'; path: string; value: string }
	| { name: 'ls'; path: string }
	| { name: 'save'; file: string }
	/** `all` lifts every filter, including the default hiding of `/?` and `/*S`. */
	| { name: 'log'; filter: string }
	| { name: 'log show'; count: number }
	/** `values` is a level in dB for the strip, or one named word. */
	| { name: 'meter'; strip: MeterStrip; index: number; values: number | Record<string, number> }
	| { name: 'meter noise'; on: boolean }
	| { name: 'press' | 'release' | 'tap'; control: string }
	| { name: 'turn'; control: string; delta: number }
	| { name: 'reset' | 'pause' | 'resume' | 'clear' | 'status' | 'help' | 'quit' | 'none' }
	| { name: 'error'; message: string }

export const COMMAND_NAMES = [
	'get',
	'set',
	'ls',
	'reset',
	'save',
	'log',
	'meter',
	'press',
	'release',
	'tap',
	'turn',
	'pause',
	'resume',
	'clear',
	'status',
	'help',
	'quit',
] as const

const DEFAULT_SHOW_COUNT = 50

export function parseCommand(line: string): Command {
	const trimmed = line.trim()
	if (trimmed === '') return { name: 'none' }
	const [word, ...words] = trimmed.split(/\s+/)
	const rest = trimmed.slice(word.length).trim()
	const error = (message: string): Command => ({ name: 'error', message })

	switch (word) {
		case 'get':
			if (words.length !== 1) return error('Usage: get <path>')
			return withPath(words[0], (path) => ({ name: 'get', path }))
		case 'set': {
			if (words.length < 2) return error('Usage: set <path> <value>')
			const value = unquote(rest.slice(words[0].length).trim())
			return withPath(words[0], (path) => ({ name: 'set', path, value }))
		}
		case 'ls':
			if (words.length > 1) return error('Usage: ls [node]')
			return withPath(words[0] ?? '/', (path) => ({ name: 'ls', path }))
		case 'save':
			// The file name may contain spaces.
			return rest === '' ? error('Usage: save <file>') : { name: 'save', file: rest }
		case 'log':
			if (words[0] === 'show') {
				if (words.length === 1) return { name: 'log show', count: DEFAULT_SHOW_COUNT }
				const count = Number(words[1])
				return words.length === 2 && Number.isInteger(count) && count > 0
					? { name: 'log show', count }
					: error('Usage: log show [n]')
			}
			return words.length === 1
				? { name: 'log', filter: words[0] }
				: error('Usage: log <glob> | log all | log show [n]')
		case 'meter':
			return parseMeter(words)
		case 'press':
		case 'release':
		case 'tap':
			if (words.length !== 1) return error(`Usage: ${word} <control>`)
			return { name: word, control: controlPath(words[0]) }
		case 'turn': {
			const delta = Number(words[1])
			if (words.length !== 2 || !Number.isInteger(delta)) return error('Usage: turn <control> <±n>')
			return { name: 'turn', control: controlPath(words[0]), delta }
		}
		case 'reset':
		case 'pause':
		case 'resume':
		case 'clear':
		case 'status':
		case 'help':
		case 'quit':
			return { name: word }
		default:
			return error(`Unknown command ${word}. Type help for the list.`)
	}
}

const METER_USAGE = 'Usage: meter <strip> <n> <dB> | meter <strip> <n> <word> <value> | meter noise on|off'

/** `meter ch 1 -10`, `meter ch 1 gateLed 1` or `meter noise on`; `-oo` is silence. */
function parseMeter(words: string[]): Command {
	const error: Command = { name: 'error', message: METER_USAGE }
	if (words[0] === 'noise') {
		return words.length === 2 && (words[1] === 'on' || words[1] === 'off')
			? { name: 'meter noise', on: words[1] === 'on' }
			: error
	}
	if (words.length !== 3 && words.length !== 4) return error
	const strip = Object.keys(METER_STRIPS).find((name) => name === words[0]) as MeterStrip | undefined
	if (!strip) return { name: 'error', message: `meter takes a strip: ${Object.keys(METER_STRIPS).join(', ')}` }
	const index = Number(words[1])
	const value = words.at(-1) === '-oo' ? -Infinity : Number(words.at(-1))
	if (!Number.isInteger(index) || Number.isNaN(value)) return error
	return { name: 'meter', strip, index, values: words.length === 3 ? value : { [words[2]]: value } }
}

/** Completion leaves a `/` after a node name, so it is dropped everywhere but at the root. */
function withPath(path: string, command: (path: string) => Command): Command {
	if (!path.startsWith('/')) return { name: 'error', message: 'A path starts with /' }
	return command(path.length > 1 && path.endsWith('/') ? path.slice(0, -1) : path)
}

const CONTROL_ROOT = '/$ctl/user'

/** A full path, or one relative to the Custom Control root such as `U1/1/bu`. */
function controlPath(path: string): string {
	const full = path.startsWith('/') ? path : `${CONTROL_ROOT}/${path}`
	return full.endsWith('/') ? full.slice(0, -1) : full
}

/** The control's path relative to the Custom Control root, as the REPL prints it. */
export function controlLabel(control: string): string {
	return control.startsWith(`${CONTROL_ROOT}/`) ? control.slice(CONTROL_ROOT.length + 1) : control
}

/** Quotes let a value be empty or keep its outer spaces. */
function unquote(value: string): string {
	return value.length >= 2 && value.startsWith('"') && value.endsWith('"') ? value.slice(1, -1) : value
}
