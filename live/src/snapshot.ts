import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Reading } from './osc-client.ts'

export interface Snapshot {
	host: string
	port: number
	takenAt: string
	readings: Reading[]
}

export interface SnapshotStore {
	readonly file: string
	pending(): Snapshot | undefined
	/** Written before the first change, so a hard kill still leaves what `--restore` needs. */
	save(snapshot: Snapshot): void
	markRestored(): void
	assertNonePending(): void
}

const PENDING = 'pending-restore.json'

export function openSnapshotStore(dir: string): SnapshotStore {
	const file = join(dir, PENDING)
	const pending = (): Snapshot | undefined =>
		existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as Snapshot) : undefined
	return {
		file,
		pending,
		save: (snapshot) => {
			mkdirSync(dir, { recursive: true })
			writeFileSync(file, JSON.stringify(snapshot, null, '\t') + '\n')
		},
		markRestored: () => {
			if (!existsSync(file)) return
			renameSync(file, join(dir, `restored-${new Date().toISOString().replace(/[:.]/g, '-')}.json`))
		},
		assertNonePending: () => {
			const snapshot = pending()
			if (snapshot) {
				throw new Error(
					`A snapshot of ${snapshot.host} from ${snapshot.takenAt} was never restored (${file}). ` +
						'Run `yarn live --restore` first.',
				)
			}
		},
	}
}
