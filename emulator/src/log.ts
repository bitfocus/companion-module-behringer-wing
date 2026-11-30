import type osc from 'osc'

export type Problem = 'unknown' | 'read-only' | 'clamped' | 'ignored' | 'node-unanswered'

export type Direction = 'in' | 'out'

export interface LogEntry {
	/** Milliseconds since the epoch. */
	time: number
	direction: Direction
	/** `ip:port` of the other side. */
	peer: string
	address: string
	args: osc.MetaArgument[]
	problem?: Problem
}

export interface LogMatch {
	address: string | RegExp
	direction?: Direction
}

export interface WaitOptions {
	/** Milliseconds before the wait rejects. */
	timeout?: number
	/** Ignores the messages already logged, for a wait on the next occurrence of a repeating message. */
	newOnly?: boolean
}

export interface MessageLog {
	add(entry: Omit<LogEntry, 'time'>): void
	/** Oldest first. */
	entries(): LogEntry[]
	clear(): void
	/** Calls `listener` with every entry added from now on; returns the call that stops it. */
	subscribe(listener: (entry: LogEntry) => void): () => void
	/** Resolves with the first matching entry, oldest first, unless `newOnly` limits it to entries added after the call. */
	waitFor(match: LogMatch, options?: WaitOptions): Promise<LogEntry>
	/** Rejects every pending wait and clears its timer. */
	dispose(): void
}

export const LOG_CAPACITY = 10_000
const DEFAULT_WAIT_TIMEOUT = 1000

interface Waiter {
	match: LogMatch
	resolve(entry: LogEntry): void
	reject(error: Error): void
	timer: ReturnType<typeof setTimeout>
}

export function createMessageLog(capacity = LOG_CAPACITY): MessageLog {
	const ring: LogEntry[] = []
	let start = 0
	const waiters = new Set<Waiter>()
	const listeners = new Set<(entry: LogEntry) => void>()

	const matches = (match: LogMatch, entry: LogEntry): boolean =>
		(match.direction === undefined || match.direction === entry.direction) &&
		(typeof match.address === 'string' ? match.address === entry.address : match.address.test(entry.address))

	const entries = (): LogEntry[] => [...ring.slice(start), ...ring.slice(0, start)]

	const settle = (waiter: Waiter): void => {
		clearTimeout(waiter.timer)
		waiters.delete(waiter)
	}

	return {
		add: (fields) => {
			const entry: LogEntry = { time: Date.now(), ...fields }
			if (ring.length < capacity) {
				ring.push(entry)
			} else {
				ring[start] = entry
				start = (start + 1) % capacity
			}
			for (const listener of listeners) listener(entry)
			for (const waiter of waiters) {
				if (matches(waiter.match, entry)) {
					settle(waiter)
					waiter.resolve(entry)
				}
			}
		},
		entries,
		clear: () => {
			ring.length = 0
			start = 0
		},
		subscribe: (listener) => {
			listeners.add(listener)
			return () => listeners.delete(listener)
		},
		waitFor: async (match, options = {}) => {
			const logged = options.newOnly ? undefined : entries().find((entry) => matches(match, entry))
			if (logged) return logged
			return new Promise<LogEntry>((resolve, reject) => {
				const timeout = options.timeout ?? DEFAULT_WAIT_TIMEOUT
				const waiter: Waiter = {
					match,
					resolve,
					reject,
					timer: setTimeout(() => {
						settle(waiter)
						reject(new Error(`No message matching ${String(match.address)} within ${timeout} ms`))
					}, timeout),
				}
				waiters.add(waiter)
			})
		},
		dispose: () => {
			listeners.clear()
			for (const waiter of waiters) {
				settle(waiter)
				waiter.reject(new Error('Emulator stopped'))
			}
		},
	}
}
