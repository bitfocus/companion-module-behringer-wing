import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { parseNodeDump, type DumpLeaf } from './node-dump.ts'
import { narrowSandbox, SANDBOX_EXTRA_LEAVES, SANDBOX_NODES, widenSandbox } from './sandbox.ts'
import { numeric, text, type OscArg, type Reply, type WingClient } from './wing-client.ts'

export interface Identity {
	raw: string
	model: string
	name: string
	firmware: string
}

export interface Snapshot {
	host: string
	identity: Identity
	takenAt: string
	dumps: Record<string, string>
	leaves: { path: string; args: OscArg[] }[]
	/** Nodes the snapshot reads back but a restore must never set. */
	readOnly?: string[]
}

export interface RestoreOutcome {
	ok: boolean
	unrestored: { path: string; expected: string; actual: string | undefined }[]
	setsSent: number
}

/** The main checkout's `.scratch/console-runs`, also when the runner runs in a worktree. */
export function consoleRunsRoot(): string {
	if (process.env.WING_CONSOLE_RUNS) return resolve(process.env.WING_CONSOLE_RUNS)
	const commonDir = execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], {
		encoding: 'utf8',
	}).trim()
	return join(dirname(commonDir), '.scratch', 'console-runs')
}

const markerFile = (): string => join(consoleRunsRoot(), 'UNRESTORED.json')

export function unrestoredSnapshot(): string | undefined {
	if (!existsSync(markerFile())) return undefined
	return (JSON.parse(readFileSync(markerFile(), 'utf8')) as { snapshot: string }).snapshot
}

export function markUnrestored(snapshotFile: string): void {
	writeFileSync(markerFile(), JSON.stringify({ snapshot: snapshotFile, since: new Date().toISOString() }, null, '\t'))
}

export function clearUnrestored(): void {
	rmSync(markerFile(), { force: true })
}

export function parseIdentity(raw: string): Identity {
	const [, , name = '', model = '', , firmware = ''] = raw.split(',')
	return { raw, model, name, firmware }
}

export async function readIdentity(client: WingClient): Promise<Identity> {
	return parseIdentity(text(await client.request('/?', [], { replyAddress: '/*' })) ?? '')
}

export function runDirectory(date = new Date()): string {
	const dir = join(consoleRunsRoot(), date.toISOString().slice(0, 10))
	mkdirSync(dir, { recursive: true })
	return dir
}

async function dumpAll(client: WingClient): Promise<Record<string, string>> {
	const dumps: Record<string, string> = {}
	for (const node of SANDBOX_NODES) dumps[node] = await client.node(node, '*')
	return dumps
}

function dumpLeaves(dumps: Record<string, string>): DumpLeaf[] {
	return Object.entries(dumps).flatMap(([node, dump]) => parseNodeDump(node, dump))
}

export async function takeSnapshot(client: WingClient, host: string, identity: Identity): Promise<Snapshot> {
	const dumps = await dumpAll(client)
	const paths = [...dumpLeaves(dumps).map((l) => l.path), ...SANDBOX_EXTRA_LEAVES]
	const replies = await client.getMany(paths)
	const missing = paths.filter((p) => !replies.get(p))
	if (missing.length > 0) throw new Error(`The snapshot got no answer for ${missing.join(', ')}`)
	return {
		host,
		identity,
		takenAt: new Date().toISOString(),
		dumps,
		leaves: paths.map((path) => ({ path, args: (replies.get(path) as Reply).args })),
	}
}

export function saveSnapshot(snapshot: Snapshot, dir: string): string {
	const file = join(dir, `snapshot-${snapshot.takenAt.replace(/[:.]/g, '-')}.json`)
	writeFileSync(file, JSON.stringify(snapshot, null, '\t'))
	return file
}

/**
 * Adds leaves outside the Sandbox nodes to the snapshot and rewrites its file, so a restore after a hard kill
 * covers them too. A leaf already in the snapshot keeps its first value.
 * @throws if the console does not answer for one of them
 */
export async function extendSnapshot(
	client: WingClient,
	snapshot: Snapshot,
	file: string,
	paths: readonly string[],
): Promise<void> {
	const known = new Set(snapshot.leaves.map((l) => l.path))
	const added = paths.filter((p) => !known.has(p))
	if (added.length === 0) return
	const replies = await client.getMany(added)
	const missing = added.filter((p) => !replies.get(p))
	if (missing.length > 0) throw new Error(`The snapshot got no answer for ${missing.join(', ')}`)
	for (const path of added) snapshot.leaves.push({ path, args: (replies.get(path) as Reply).args })
	writeFileSync(file, JSON.stringify(snapshot, null, '\t'))
}

/**
 * Makes `client` drop every set under the snapshot's read-only nodes, for a restore that runs without the runner's
 * guard. A leaf there that differs stays unrestored.
 * @returns the dropped addresses, filled as the restore runs
 */
export function refuseReadOnly(client: WingClient, snapshot: Snapshot): string[] {
	const nodes = snapshot.readOnly ?? []
	const dropped: string[] = []
	const set = client.set.bind(client)
	client.set = (address, arg) => {
		if (nodes.some((node) => address === node || address.startsWith(`${node}/`))) dropped.push(address)
		else set(address, arg)
	}
	return dropped
}

export function loadSnapshot(file: string): Snapshot {
	return JSON.parse(readFileSync(file, 'utf8')) as Snapshot
}

// A send's pan is read-only while its pan link is on, so the link goes back last, after the pan.
const RESTORED_LAST = /\/plink$/

/**
 * A float leaf goes back as its value in units, so a restore is as exact as the console's own read-back; the rest
 * goes back as the text the console printed, which it parses the way a scene load does.
 */
export function restoreArg(args: OscArg[]): OscArg {
	if (args.length === 3 && args[1].type === 'f' && args[2].type === 'f') return { type: 'f', value: args[2].value }
	return { type: 's', value: String(args[0]?.value ?? '') }
}

function sameValue(expected: OscArg[], actual: Reply | undefined): boolean {
	if (!actual) return false
	if (text(actual) !== String(expected[0]?.value ?? '')) return false
	const want = expected[2]?.value
	const got = numeric(actual)
	if (typeof want === 'number' && got !== undefined)
		return Math.abs(want - got) <= Math.max(1e-4, Math.abs(want) * 1e-5)
	return true
}

const pause = async (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

/** @returns the number of sets sent */
async function restoreChangedLeaves(client: WingClient, snapshot: Snapshot): Promise<number> {
	const byPath = new Map(snapshot.leaves.map((l) => [l.path, l.args]))
	const wanted = dumpLeaves(snapshot.dumps)
	let sent = 0
	for (let pass = 0; pass < 4; pass++) {
		const now = new Map(dumpLeaves(await dumpAll(client)).map((l) => [l.path, l.value]))
		const changed = wanted.filter((l) => now.get(l.path) !== l.value)
		if (changed.length === 0) return sent
		const ordered = [
			...changed.filter((l) => !RESTORED_LAST.test(l.path)),
			...changed.filter((l) => RESTORED_LAST.test(l.path)),
		]
		for (const leaf of ordered) {
			const args = byPath.get(leaf.path)
			client.set(leaf.path, args ? restoreArg(args) : { type: 's', value: leaf.value })
			sent++
			// Model and mode switches rebuild their node; the leaves after them need it in place.
			await pause(/\/(mdl|mode|dlymode)$/.test(leaf.path) ? 100 : 5)
		}
		await pause(150)
	}
	return sent
}

/**
 * Puts the Sandbox back as the snapshot has it. Stop every module instance first: a value set by this client
 * reaches no module, so a running one would keep the old value in its cache.
 * @param full also reads back every leaf of the node dumps, not only the leaves outside them
 */
export async function restoreSnapshot(client: WingClient, snapshot: Snapshot, full: boolean): Promise<RestoreOutcome> {
	widenSandbox(snapshot.leaves.map((l) => l.path))
	try {
		return await restoreLeaves(client, snapshot, full)
	} finally {
		narrowSandbox()
	}
}

async function restoreLeaves(client: WingClient, snapshot: Snapshot, full: boolean): Promise<RestoreOutcome> {
	let setsSent = await restoreChangedLeaves(client, snapshot)
	const dumped = new Set(dumpLeaves(snapshot.dumps).map((l) => l.path))
	const checked = full ? snapshot.leaves : snapshot.leaves.filter((l) => !dumped.has(l.path))
	for (let pass = 0; pass < 3; pass++) {
		const replies = await client.getMany(checked.map((l) => l.path))
		const differing = checked.filter((l) => !sameValue(l.args, replies.get(l.path)))
		if (differing.length === 0) break
		for (const leaf of differing) {
			client.set(leaf.path, restoreArg(leaf.args))
			setsSent++
			await pause(5)
		}
		await pause(150)
	}
	const replies = await client.getMany(checked.map((l) => l.path))
	const unrestored = checked
		.filter((l) => !sameValue(l.args, replies.get(l.path)))
		.map((l) => ({ path: l.path, expected: String(l.args[0]?.value ?? ''), actual: text(replies.get(l.path)) }))
	const dumpsNow = await dumpAll(client)
	for (const node of SANDBOX_NODES) {
		if (dumpsNow[node] !== snapshot.dumps[node]) {
			const want = new Map(parseNodeDump(node, snapshot.dumps[node]).map((l) => [l.path, l.value]))
			for (const leaf of parseNodeDump(node, dumpsNow[node])) {
				if (want.get(leaf.path) !== leaf.value && !unrestored.some((u) => u.path === leaf.path)) {
					unrestored.push({ path: leaf.path, expected: want.get(leaf.path) ?? '(absent)', actual: leaf.value })
				}
			}
		}
	}
	return { ok: unrestored.length === 0, unrestored, setsSent }
}
