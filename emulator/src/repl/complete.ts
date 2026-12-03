import { COMMAND_NAMES } from './parse.ts'

const PATH_COMMANDS = new Set(['get', 'set', 'ls', 'press', 'release', 'tap', 'turn'])

/** Readline completion of command names, then of paths one segment at a time for the commands that take one. */
export function complete(line: string, children: (path: string) => string[] | undefined): [string[], string] {
	const words = line.split(' ')
	const word = words[words.length - 1]
	if (words.length === 1) return [COMMAND_NAMES.filter((name) => name.startsWith(word)).map((name) => `${name} `), word]
	if (words.length !== 2 || !PATH_COMMANDS.has(words[0])) return [[], word]

	const partial = word === '' ? '/' : word
	const slash = partial.lastIndexOf('/')
	const parent = partial.slice(0, slash)
	const prefix = partial.slice(slash + 1)
	const names = children(parent === '' ? '/' : parent) ?? []
	const candidates = names
		.filter((name) => name.startsWith(prefix))
		.map((name) => {
			const path = `${parent}/${name}`
			return children(path) ? `${path}/` : path
		})
	return [candidates, word]
}
