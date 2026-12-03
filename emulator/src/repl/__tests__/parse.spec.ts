import { describe, expect, test } from 'vitest'
import { parseCommand } from '../parse.ts'

describe('parseCommand', () => {
	test.each([
		['get /ch/1/fdr', { name: 'get', path: '/ch/1/fdr' }],
		['  set /ch/1/fdr   -6.0 ', { name: 'set', path: '/ch/1/fdr', value: '-6.0' }],
		['ls', { name: 'ls', path: '/' }],
		['ls /ch/1', { name: 'ls', path: '/ch/1' }],
		['reset', { name: 'reset' }],
		['save show.json', { name: 'save', file: 'show.json' }],
		['log /ch/*', { name: 'log', filter: '/ch/*' }],
		['log all', { name: 'log', filter: 'all' }],
		['log show', { name: 'log show', count: 50 }],
		['log show 5', { name: 'log show', count: 5 }],
		['meter ch 1 -10', { name: 'meter', strip: 'ch', index: 1, values: -10 }],
		['meter main 2 -oo', { name: 'meter', strip: 'main', index: 2, values: -Infinity }],
		['meter ch 3 gateLed 1', { name: 'meter', strip: 'ch', index: 3, values: { gateLed: 1 } }],
		['meter noise on', { name: 'meter noise', on: true }],
		['meter noise off', { name: 'meter noise', on: false }],
		['press /$ctl/user/U1/1/bu', { name: 'press', control: '/$ctl/user/U1/1/bu' }],
		['press U1/1/bu', { name: 'press', control: '/$ctl/user/U1/1/bu' }],
		['release MM/2/bu/', { name: 'release', control: '/$ctl/user/MM/2/bu' }],
		['tap 3/2/bd', { name: 'tap', control: '/$ctl/user/3/2/bd' }],
		['turn 3/2/enc +3', { name: 'turn', control: '/$ctl/user/3/2/enc', delta: 3 }],
		['turn 3/2/enc -1', { name: 'turn', control: '/$ctl/user/3/2/enc', delta: -1 }],
		['turn /$ctl/user/3/2/enc 3', { name: 'turn', control: '/$ctl/user/3/2/enc', delta: 3 }],
		['pause', { name: 'pause' }],
		['resume', { name: 'resume' }],
		['clear', { name: 'clear' }],
		['status', { name: 'status' }],
		['help', { name: 'help' }],
		['quit', { name: 'quit' }],
		['', { name: 'none' }],
	])('%j', (line, command) => {
		expect(parseCommand(line)).toEqual(command)
	})

	test('drops the trailing slash that completing a node leaves', () => {
		expect(parseCommand('ls /ch/1/eq/')).toEqual({ name: 'ls', path: '/ch/1/eq' })
		expect(parseCommand('ls /')).toEqual({ name: 'ls', path: '/' })
	})

	test('keeps the spaces inside a set value, so names with spaces can be typed', () => {
		expect(parseCommand('set /ch/1/name Lead  Vox')).toEqual({ name: 'set', path: '/ch/1/name', value: 'Lead  Vox' })
	})

	test('takes an empty quoted set value as the empty string', () => {
		expect(parseCommand('set /ch/1/name ""')).toEqual({ name: 'set', path: '/ch/1/name', value: '' })
	})

	test.each([
		['get', 'Usage: get <path>'],
		['set /ch/1/fdr', 'Usage: set <path> <value>'],
		['save', 'Usage: save <file>'],
		['log', 'Usage: log <glob> | log all | log show [n]'],
		['log show many', 'Usage: log show [n]'],
		['get ch/1/fdr', 'A path starts with /'],
		['meter ch 1', 'Usage: meter <strip> <n> <dB> | meter <strip> <n> <word> <value> | meter noise on|off'],
		['meter ch one -10', 'Usage: meter <strip> <n> <dB> | meter <strip> <n> <word> <value> | meter noise on|off'],
		['meter ch 1 loud', 'Usage: meter <strip> <n> <dB> | meter <strip> <n> <word> <value> | meter noise on|off'],
		['meter noise', 'Usage: meter <strip> <n> <dB> | meter <strip> <n> <word> <value> | meter noise on|off'],
		['meter in 1 -10', 'meter takes a strip: ch, aux, bus, main, mtx, dca, fx, mon, rta'],
		['press', 'Usage: press <control>'],
		['release U1/1/bu x', 'Usage: release <control>'],
		['tap', 'Usage: tap <control>'],
		['turn 3/2/enc x', 'Usage: turn <control> <±n>'],
		['turn 3/2/enc 1.5', 'Usage: turn <control> <±n>'],
		['turn 3/2/enc', 'Usage: turn <control> <±n>'],
		['frobnicate', 'Unknown command frobnicate. Type help for the list.'],
	])('%j is an error', (line, message) => {
		expect(parseCommand(line)).toEqual({ name: 'error', message })
	})
})
