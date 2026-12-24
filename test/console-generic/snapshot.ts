import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseNodeDump } from '../console/node-dump.ts'
import { consoleRunsRoot, type Identity } from '../console/snapshot.ts'
import type { OscArg, WingClient } from '../console/wing-client.ts'
import { definitionOf, modelFor } from './classify.ts'
import { preampLeaf } from './preamp.ts'

export interface Snapshot {
	kind: 'generic'
	host: string
	identity: Identity
	takenAt: string
	/** The `*` dump of each strip and model block a check sets in. */
	dumps: Record<string, string>
	/** Every leaf of the dumps and every other leaf a check sets, as its Get answered before the first set. */
	leaves: { path: string; args: OscArg[] }[]
	/**
	 * A `$` twin and the leaf it sets once the runner has given its strip that source, such as `/ch/40/in/set/$g` and
	 * the headamp gain of the local input; the restore puts the leaf back.
	 */
	twins?: Record<string, string>
}

const STRIP = /^\/(ch|aux|bus|mtx|main|dca|fx|mgrp)\/[^/]+/

/** The node whose dump holds `path`: its strip, else its model block; undefined for a leaf on its own. */
export function nodeOf(path: string): string | undefined {
	const strip = STRIP.exec(path)?.[0]
	if (strip) return strip
	return modelFor(path)?.leaf.replace(/\/mdl$/, '')
}

const under = (path: string, node: string): boolean => path === node || path.startsWith(`${node}/`)

/**
 * Whether a restore puts `path` back. A dump has no `$` leaves, so a `$` leaf counts only when it was read on its own;
 * a child that a model switch brings in counts through its node.
 */
export function covers(snapshot: Snapshot, path: string): boolean {
	if (snapshot.leaves.some((l) => l.path === path)) return true
	const twin = snapshot.twins?.[path]
	if (twin && snapshot.leaves.some((l) => l.path === twin)) return true
	return Object.keys(snapshot.dumps).some((node) => under(path, node) && !path.slice(node.length).includes('/$'))
}

export function dumpLeaves(dumps: Record<string, string>): { path: string; value: string }[] {
	return Object.entries(dumps).flatMap(([node, dump]) => parseNodeDump(node, dump))
}

/** Adds the nodes and leaves of `paths` that the snapshot lacks; a leaf that does not answer now is left out. */
export async function extendSnapshot(
	client: WingClient,
	snapshot: Snapshot,
	paths: readonly string[],
	file?: string,
): Promise<string[]> {
	// A dump holds no `$` leaf, so a `$` leaf is read on its own and its strip is dumped only for its other paths.
	const nodes = [...new Set(paths.filter((p) => !p.includes('/$')).flatMap((p) => nodeOf(p) ?? []))]
		.filter((n) => !Object.keys(snapshot.dumps).some((d) => under(n, d)))
		.sort((a, b) => a.length - b.length)
		.filter((n, i, all) => !all.slice(0, i).some((d) => under(n, d)))
	for (const node of nodes) {
		for (const nested of Object.keys(snapshot.dumps).filter((d) => under(d, node))) delete snapshot.dumps[nested]
		snapshot.dumps[node] = await client.node(node, '*')
	}
	const known = new Set(snapshot.leaves.map((l) => l.path))
	const leaves = paths.filter((p) => definitionOf(p)?.type !== 'node')
	const wanted = [...new Set([...dumpLeaves(snapshot.dumps).map((l) => l.path), ...leaves])].filter(
		(p) => !known.has(p),
	)
	const replies = await client.getMany(wanted)
	const missing = wanted.filter((p) => !replies.get(p))
	for (const path of wanted) {
		const reply = replies.get(path)
		if (reply) snapshot.leaves.push({ path, args: reply.args })
	}
	if (file) writeFileSync(file, JSON.stringify(snapshot, null, '\t'))
	return missing
}

export async function takeSnapshot(
	client: WingClient,
	host: string,
	identity: Identity,
	paths: readonly string[],
): Promise<Snapshot> {
	const snapshot: Snapshot = {
		kind: 'generic',
		host,
		identity,
		takenAt: new Date().toISOString(),
		dumps: {},
		leaves: [],
		twins: Object.fromEntries(paths.flatMap((p) => (preampLeaf(p) ? [[p, preampLeaf(p) as string]] : []))),
	}
	await extendSnapshot(client, snapshot, [...paths, ...Object.values(snapshot.twins ?? {})])
	return snapshot
}

export function saveSnapshot(snapshot: Snapshot, dir: string): string {
	const file = join(dir, `generic-snapshot-${snapshot.takenAt.replace(/[:.]/g, '-')}.json`)
	writeFileSync(file, JSON.stringify(snapshot, null, '\t'))
	return file
}

export function loadSnapshot(file: string): Snapshot {
	return JSON.parse(readFileSync(file, 'utf8')) as Snapshot
}

// Its own marker, so that `yarn test:console:restore` never takes this snapshot for one of `test/console/`.
const markerFile = (): string => join(consoleRunsRoot(), 'UNRESTORED-generic.json')
const sharedMarker = (): string => join(consoleRunsRoot(), 'UNRESTORED.json')

/** A snapshot an earlier run of either suite left unrestored. */
export function unrestoredSnapshot(): string | undefined {
	for (const file of [markerFile(), sharedMarker()]) {
		if (existsSync(file)) return (JSON.parse(readFileSync(file, 'utf8')) as { snapshot: string }).snapshot
	}
	return undefined
}

export function markUnrestored(snapshotFile: string): void {
	writeFileSync(markerFile(), JSON.stringify({ snapshot: snapshotFile, since: new Date().toISOString() }, null, '\t'))
}

export function clearUnrestored(): void {
	rmSync(markerFile(), { force: true })
}

export function genericUnrestored(): string | undefined {
	if (!existsSync(markerFile())) return undefined
	return (JSON.parse(readFileSync(markerFile(), 'utf8')) as { snapshot: string }).snapshot
}
