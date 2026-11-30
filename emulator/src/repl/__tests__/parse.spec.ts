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
		['frobnicate', 'Unknown command frobnicate. Type help for the list.'],
	])('%j is an error', (line, message) => {
		expect(parseCommand(line)).toEqual({ name: 'error', message })
	})
})
