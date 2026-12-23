import { widenSandbox, narrowSandbox } from '../console/sandbox.ts'
import { restoreSnapshot, type Snapshot } from '../console/snapshot.ts'
import { text, type OscArg, type WingClient } from '../console/wing-client.ts'
import { getOnce, pollUntil } from './readback.ts'

export interface LocalRestore {
	ok: boolean
	setsSent: number
	/** Leaves still changed after every fallback; later checks skip them and the run goes on. */
	quarantined: { path: string; expected: string; actual: string | undefined }[]
}

/**
 * The ways back for a leaf whose text set did not take: the integer argument as the console reported it, then the
 * same plus one, for the leaves whose Get reads one lower than the text (colours, connections, the selected strip).
 */
function fallbacks(args: readonly OscArg[]): OscArg[] {
	const int = args.find((a, i) => i > 0 && a.type === 'i')
	const value = Number(args[2]?.value ?? int?.value)
	if (!Number.isFinite(value)) return []
	return [
		{ type: 'i', value },
		{ type: 'i', value: value + 1 },
	]
}

/** Puts the Sandbox back; leaves that will not go back are quarantined, not fatal. Stop every module instance first. */
export async function restoreLocal(client: WingClient, snapshot: Snapshot): Promise<LocalRestore> {
	const outcome = await restoreSnapshot(client, snapshot, true)
	let setsSent = outcome.setsSent
	const quarantined: LocalRestore['quarantined'] = []
	const byPath = new Map(snapshot.leaves.map((l) => [l.path, l.args]))
	widenSandbox(snapshot.leaves.map((l) => l.path))
	try {
		for (const leaf of outcome.unrestored) {
			const args = byPath.get(leaf.path)
			let back = false
			for (const arg of args ? fallbacks(args) : []) {
				client.set(leaf.path, arg)
				setsSent++
				const r = await pollUntil(client, leaf.path, (reply) => text(reply) === leaf.expected, 300)
				if (r.ok) {
					back = true
					break
				}
			}
			if (!back) quarantined.push({ ...leaf, actual: text(await getOnce(client, leaf.path)) ?? leaf.actual })
		}
	} finally {
		narrowSandbox()
	}
	return { ok: quarantined.length === 0, setsSent, quarantined }
}
