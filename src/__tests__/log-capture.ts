import { afterEach, beforeEach, vi, type Mock } from 'vitest'
import type { LogLevel } from '@companion-module/base'

export interface LogEntry {
	source: string | undefined
	level: LogLevel
	message: string
}

export type CapturedLogs = Record<LogLevel, Mock<(message: string) => void>> & { entries: LogEntry[] }

/**
 * Call at the top of a test file or describe block. Installs a recording Companion log sink before each test
 * and removes it after, so every logger made with `createModuleLogger` reports here.
 */
export function captureLogs(): CapturedLogs {
	const logs: CapturedLogs = { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn(), entries: [] }

	beforeEach(() => {
		for (const level of ['debug', 'info', 'warn', 'error'] as const) logs[level].mockReset()
		logs.entries.length = 0
		globalThis.COMPANION_LOGGER = (source, level, message) => {
			logs.entries.push({ source, level, message })
			logs[level](message)
		}
	})

	afterEach(() => {
		globalThis.COMPANION_LOGGER = undefined
	})

	return logs
}
