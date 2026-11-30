import { describe, expect, test } from 'vitest'
import { createMessageLog, type LogEntry } from '../log.ts'

const entry = (address: string): Omit<LogEntry, 'time'> => ({
	direction: 'in',
	peer: '127.0.0.1:1',
	address,
	args: [],
})

describe('message log', () => {
	test('keeps the newest 10,000 entries', () => {
		const log = createMessageLog()
		for (let i = 0; i < 10_005; i++) log.add(entry(`/n/${i}`))

		const entries = log.entries()
		expect(entries).toHaveLength(10_000)
		expect(entries[0].address).toBe('/n/5')
		expect(entries.at(-1)?.address).toBe('/n/10004')
	})

	test('clear empties it', () => {
		const log = createMessageLog()
		log.add(entry('/a'))
		log.clear()

		expect(log.entries()).toEqual([])
	})

	test('stamps each entry with the time', () => {
		const log = createMessageLog()
		const before = Date.now()
		log.add(entry('/a'))

		expect(log.entries()[0].time).toBeGreaterThanOrEqual(before)
	})
})
