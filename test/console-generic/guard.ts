import type { NativeClient } from '../console/native-client.ts'
import type { WingClient } from '../console/wing-client.ts'
import { heldBack } from './plan.ts'

const NEVER_SET = /^\/dca\/16(\/|$)/
const NATIVE_TIMEOUT_MS = 3000

export interface RunnerGuard {
	readonly refused: string[]
	consent(path: string): void
}

/**
 * Wraps the runner's own clients in place, on top of the Sandbox check of `WingClient`: a set under DCA 16 is dropped,
 * and so is a set on a held-back path without consent. Over native the dropped set throws, and a set without an answer
 * throws after 3 s.
 */
export function guardRunner(client: WingClient, native: NativeClient): RunnerGuard {
	const refused: string[] = []
	const consented = new Set<string>()
	const refuses = (path: string): boolean =>
		NEVER_SET.test(path) || (heldBack(path) !== undefined && !consented.has(path))
	const oscSet = client.set.bind(client)
	client.set = (address, arg) => {
		if (refuses(address)) refused.push(address)
		else oscSet(address, arg)
	}
	const nativeSet = native.set.bind(native)
	native.set = async (path, value) => {
		if (refuses(path)) {
			refused.push(path)
			throw new Error(`Refused a native set on ${path}`)
		}
		let timer: ReturnType<typeof setTimeout> | undefined
		const timeout = new Promise<never>((_, reject) => {
			timer = setTimeout(() => reject(new Error(`No answer over native for ${path}`)), NATIVE_TIMEOUT_MS)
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
			if (!NEVER_SET.test(path)) consented.add(path)
		},
	}
}
