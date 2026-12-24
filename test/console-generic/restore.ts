import { restoreArg } from '../console/snapshot.ts'
import { numeric, text, type OscArg, type Reply, type WingClient } from '../console/wing-client.ts'
import { SWAP_LEAF } from './classify.ts'
import { getOnce, pollUntil, sleep } from './readback.ts'
import { dumpLeaves, type Snapshot } from './snapshot.ts'

export interface LocalRestore {
	ok: boolean
	setsSent: number
	/** Leaves still changed after every fallback; later checks skip them and the run goes on. */
	quarantined: { path: string; expected: string; actual: string | undefined }[]
}

// A send's pan is read-only while its pan link is on, so the link goes back last, after the pan.
const RESTORED_LAST = /\/plink$/

function sameValue(expected: OscArg[], actual: Reply | undefined): boolean {
	if (!actual) return false
	if (text(actual) !== String(expected[0]?.value ?? '')) return false
	const want = expected[2]?.value
	const got = numeric(actual)
	if (typeof want === 'number' && got !== undefined)
		return Math.abs(want - got) <= Math.max(1e-4, Math.abs(want) * 1e-5)
	return true
}

async function dumpAll(client: WingClient, snapshot: Snapshot): Promise<Record<string, string>> {
	const dumps: Record<string, string> = {}
	for (const node of Object.keys(snapshot.dumps)) dumps[node] = await client.node(node, '*')
	return dumps
}

async function restoreDumps(client: WingClient, snapshot: Snapshot): Promise<number> {
	const byPath = new Map(snapshot.leaves.map((l) => [l.path, l.args]))
	const wanted = dumpLeaves(snapshot.dumps)
	let sent = 0
	for (let pass = 0; pass < 4; pass++) {
		const now = new Map(dumpLeaves(await dumpAll(client, snapshot)).map((l) => [l.path, l.value]))
		const changed = wanted.filter((l) => now.get(l.path) !== l.value)
		if (changed.length === 0) return sent
		const ordered = [
			...changed.filter((l) => SWAP_LEAF.test(l.path)),
			...changed.filter((l) => !SWAP_LEAF.test(l.path) && !RESTORED_LAST.test(l.path)),
			...changed.filter((l) => RESTORED_LAST.test(l.path)),
		]
		for (const leaf of ordered) {
			const args = byPath.get(leaf.path)
			client.set(leaf.path, args ? restoreArg(args) : { type: 's', value: leaf.value })
			sent++
			// A model or mode switch rebuilds its node; the leaves after it need it in place.
			await sleep(SWAP_LEAF.test(leaf.path) ? 100 : 5)
		}
		await sleep(150)
	}
	return sent
}

/**
 * The ways back for a leaf whose text set did not take: the integer argument as the console reported it, then the
 * same plus one, for the leaves whose Get reads one lower than the text (colours, connections, the selected strip).
 */
function fallbacks(args: readonly OscArg[]): OscArg[] {
	if (args.length === 3 && args[1].type === 'f' && args[2].type === 'f') return []
	const value = Number(args[2]?.value)
	if (!Number.isFinite(value)) return []
	return [
		{ type: 'i', value },
		{ type: 'i', value: value + 1 },
	]
}

/**
 * Puts every leaf of the snapshot back and reads it back; leaves that will not go back are quarantined, not fatal.
 * Stop every module instance first: a value this client sets reaches no module, so a running one keeps its old value.
 */
export async function restoreLocal(client: WingClient, snapshot: Snapshot): Promise<LocalRestore> {
	let setsSent = await restoreDumps(client, snapshot)
	for (let pass = 0; pass < 3; pass++) {
		const replies = await client.getMany(snapshot.leaves.map((l) => l.path))
		const differing = snapshot.leaves.filter((l) => !sameValue(l.args, replies.get(l.path)))
		if (differing.length === 0) break
		for (const leaf of [...differing].sort(
			(a, b) => Number(!SWAP_LEAF.test(a.path)) - Number(!SWAP_LEAF.test(b.path)),
		)) {
			client.set(leaf.path, restoreArg(leaf.args))
			setsSent++
			await sleep(SWAP_LEAF.test(leaf.path) ? 100 : 5)
		}
		await sleep(150)
	}
	const replies = await client.getMany(snapshot.leaves.map((l) => l.path))
	const quarantined: LocalRestore['quarantined'] = []
	for (const leaf of snapshot.leaves.filter((l) => !sameValue(l.args, replies.get(l.path)))) {
		const expected = String(leaf.args[0]?.value ?? '')
		let back = false
		for (const arg of fallbacks(leaf.args)) {
			client.set(leaf.path, arg)
			setsSent++
			if ((await pollUntil(client, leaf.path, (r) => sameValue(leaf.args, r), 300)).ok) {
				back = true
				break
			}
		}
		if (!back) quarantined.push({ path: leaf.path, expected, actual: text(await getOnce(client, leaf.path)) })
	}
	return { ok: quarantined.length === 0, setsSent, quarantined }
}
