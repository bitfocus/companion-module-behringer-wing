import { describe, expect, it } from 'vitest'
import { createModuleLogger } from '@companion-module/base'
import { captureLogs } from './log-capture.js'

const logger = createModuleLogger('Area')

describe('captureLogs', () => {
	const logs = captureLogs()

	it('records each line by level, with its source', () => {
		logger.warn('first')
		logger.debug('second')

		expect(logs.warn).toHaveBeenCalledExactlyOnceWith('first')
		expect(logs.debug).toHaveBeenCalledExactlyOnceWith('second')
		expect(logs.entries).toEqual([
			{ source: 'Area', level: 'warn', message: 'first' },
			{ source: 'Area', level: 'debug', message: 'second' },
		])
	})

	it('starts every test empty', () => {
		expect(logs.warn).not.toHaveBeenCalled()
		expect(logs.entries).toEqual([])
	})
})

describe('after a test with captured logs', () => {
	it("restores Companion's log sink", () => {
		expect(globalThis.COMPANION_LOGGER).toBeUndefined()
	})
})
