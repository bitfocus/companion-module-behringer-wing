import { mkdtempSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { openSnapshotStore, type Snapshot } from '../src/snapshot.ts'

const snapshot: Snapshot = {
	host: '192.168.1.10',
	port: 2223,
	takenAt: '2026-12-05T10:00:00.000Z',
	readings: [{ path: '/ch/40/fdr', ascii: '-12.0', args: [{ type: 's', value: '-12.0' }] }],
}

describe('the snapshot store', () => {
	const dir = (): string => mkdtempSync(join(tmpdir(), 'live-snapshot-'))

	it('has nothing pending at first', () => {
		expect(openSnapshotStore(dir()).pending()).toBeUndefined()
	})

	it('keeps a saved snapshot on disk until it is marked restored', () => {
		const at = dir()
		openSnapshotStore(at).save(snapshot)
		expect(openSnapshotStore(at).pending()).toEqual(snapshot)
		openSnapshotStore(at).markRestored()
		expect(openSnapshotStore(at).pending()).toBeUndefined()
	})

	it('refuses a new run while a snapshot is not restored', () => {
		const at = dir()
		openSnapshotStore(at).save(snapshot)
		expect(() => openSnapshotStore(at).assertNonePending()).toThrow(/--restore/)
	})

	it('keeps the restored snapshot for the record', () => {
		const at = dir()
		const store = openSnapshotStore(at)
		store.save(snapshot)
		store.markRestored()
		expect(readdirSync(at).some((name) => name.startsWith('restored-'))).toBe(true)
	})
})
