import type { NativeClient } from '../console/native-client.ts'
import type { WingClient } from '../console/wing-client.ts'
import { effectOf } from './effects.ts'

const NATIVE_TIMEOUT_MS = 3000

export interface RunnerGuard {
	readonly refused: string[]
}

/**
 * Wraps the runner's own clients in place. A set goes out only on a path the snapshot covers whose effect is a plain
 * `set`, so the restore can put back whatever the runner changed and the runner never saves, deletes or recalls.
 * Over native a dropped set throws, and a set without an answer throws after 3 s and closes the native client.
 */
export function guardRunner(
	client: WingClient,
	native: NativeClient | undefined,
	covered: (path: string) => boolean,
): RunnerGuard {
	const refused: string[] = []
	const refuses = (path: string): boolean => effectOf(path) !== 'set' || !covered(path)
	client.set = (address, arg) => {
		if (refuses(address)) refused.push(address)
		else client.sendRaw(address, [arg])
	}
	if (!native) return { refused }
	const nativeSet = native.set.bind(native)
	let lost = false
	native.set = async (path, value) => {
		if (refuses(path)) {
			refused.push(path)
			throw new Error(`Refused a native set on ${path}: not in the snapshot, or not a plain set`)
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
	return { refused }
}
