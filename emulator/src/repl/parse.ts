export type Command =
	| { name: 'get'; path: string }
	| { name: 'set'; path: string; value: string }
	| { name: 'ls'; path: string }
	| { name: 'save'; file: string }
	/** `all` lifts every filter, including the default hiding of `/?` and `/*S`. */
	| { name: 'log'; filter: string }
	| { name: 'log show'; count: number }
	| { name: 'reset' | 'pause' | 'resume' | 'clear' | 'status' | 'help' | 'quit' | 'none' }
	| { name: 'error'; message: string }

export const COMMAND_NAMES = [
	'get',
	'set',
	'ls',
	'reset',
	'save',
	'log',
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

/** Completion leaves a `/` after a node name, so it is dropped everywhere but at the root. */
function withPath(path: string, command: (path: string) => Command): Command {
	if (!path.startsWith('/')) return { name: 'error', message: 'A path starts with /' }
	return command(path.length > 1 && path.endsWith('/') ? path.slice(0, -1) : path)
}

/** Quotes let a value be empty or keep its outer spaces. */
function unquote(value: string): string {
	return value.length >= 2 && value.startsWith('"') && value.endsWith('"') ? value.slice(1, -1) : value
}
