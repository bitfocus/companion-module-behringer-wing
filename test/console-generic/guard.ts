import type { NativeClient } from '../console/native-client.ts'
import type { WingClient } from '../console/wing-client.ts'
import { mayConsentTo, mayRunnerSet } from './plan.ts'

export const READ_ONLY = ['/dca/16'] as const
const NEVER_SET = /^\/dca\/16(\/|$)/
const NATIVE_TIMEOUT_MS = 3000

export interface RunnerGuard {
	readonly refused: string[]
	consent(path: string): void
}

/**
 * Wraps the runner's own clients in place: a set the runner may not make is dropped, as is a set under DCA 16 or on a
 * held-back path without consent. Over native the dropped set throws, and a set without an answer throws after 3 s
 * and closes the native client.
 */
export function guardRunner(client: WingClient, native: NativeClient): RunnerGuard {
	const refused: string[] = []
	const consented = new Set<string>()
	const refuses = (path: string): boolean => NEVER_SET.test(path) || (!mayRunnerSet(path) && !consented.has(path))
	const oscSet = client.set.bind(client)
	client.set = (address, arg) => {
		if (refuses(address)) refused.push(address)
		else oscSet(address, arg)
	}
	const nativeSet = native.set.bind(native)
	let lost = false
	native.set = async (path, value) => {
		if (refuses(path)) {
			refused.push(path)
			throw new Error(`Refused a native set on ${path}`)
		}
		if (lost) throw new Error(`The native client was closed after a set got no answer; not sending ${path}`)
		let timer: ReturnType<typeof setTimeout> | undefined
		const timeout = new Promise<never>((_, reject) => {
			timer = setTimeout(() => {
				// The set waits in the client's queue and would still go out once the console answers, after the restore.
				lost = true
				native.close()
				reject(new Error(`No answer over native for ${path}`))
			}, NATIVE_TIMEOUT_MS)
		})
		try {
			return await Promise.race([nativeSet(path, value), timeout])
		} finally {
			clearTimeout(timer)
		}
	}
	return {
		refused,
		consent: (path) => {
			if (mayConsentTo(path)) consented.add(path)
		},
	}
}
