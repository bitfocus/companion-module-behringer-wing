import { expect, test } from 'vitest'
import { parseFlags } from '../flags.ts'

test('defaults to a compact console on 127.0.0.1:2223 and native 2222 with no state file', () => {
	expect(parseFlags([])).toEqual({ model: 'compact', host: '127.0.0.1', port: 2223, nativePort: 2222 })
})

test('takes every flag, also in --flag=value form', () => {
	expect(
		parseFlags([
			'--model',
			'rack',
			'--state=show.json',
			'--host',
			'0.0.0.0',
			'--port',
			'3000',
			'--native-port',
			'3001',
		]),
	).toEqual({
		model: 'rack',
		host: '0.0.0.0',
		port: 3000,
		nativePort: 3001,
		stateFile: 'show.json',
	})
})

test.each([
	[['--model', 'x32'], '--model must be full, rack or compact'],
	[['--port', '0'], '--port must be a number from 1 to 65535'],
	[['--port', 'abc'], '--port must be a number from 1 to 65535'],
	[['--native-port', '70000'], '--native-port must be a number from 1 to 65535'],
	[['--bind', '0.0.0.0'], "Unknown option '--bind'"],
])('%j is refused', (argv, message) => {
	expect(() => parseFlags(argv)).toThrow(message)
})
