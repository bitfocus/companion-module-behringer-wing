import { spawn } from 'node:child_process'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { TestProject } from 'vitest/node'
import { readResults, writeReport } from './report.ts'
import {
	clearUnrestored,
	loadSnapshot,
	markUnrestored,
	readIdentity,
	restoreSnapshot,
	runDirectory,
	saveSnapshot,
	takeSnapshot,
	unrestoredSnapshot,
	type Snapshot,
} from './snapshot.ts'
import { WingClient } from './wing-client.ts'

declare module 'vitest' {
	export interface ProvidedContext {
		wingHost: string
		snapshotFile: string
		resultsFile: string
	}
}

export const REQUIRED_MODEL = 'wing-compact'

export default async function setup(project: TestProject): Promise<() => Promise<void>> {
	const host = process.env.WING_HOST
	if (!host) throw new Error('Set WING_HOST to the console address; the console checks change values on it.')
	const pending = unrestoredSnapshot()
	if (pending) throw new Error(`An earlier run left ${pending} unrestored. Run yarn test:console:restore first.`)

	const client = await WingClient.open(host)
	const identity = await readIdentity(client)
	console.log(`Console at ${host}: model ${identity.model}, firmware ${identity.firmware} (${identity.name})`)
	if (identity.model !== REQUIRED_MODEL) {
		await client.close()
		throw new Error(
			`Refusing to run: the console is ${identity.model || 'unknown'}, the checks are for ${REQUIRED_MODEL}`,
		)
	}

	const dir = runDirectory()
	const snapshot: Snapshot = await takeSnapshot(client, host, identity)
	const snapshotFile = saveSnapshot(snapshot, dir)
	markUnrestored(snapshotFile)
	const stamp = snapshot.takenAt.replace(/[:.]/g, '-')
	const resultsFile = join(dir, `results-${stamp}.jsonl`)
	console.log(`Snapshot of ${snapshot.leaves.length} paths in ${snapshotFile}`)

	project.provide('wingHost', host)
	project.provide('snapshotFile', snapshotFile)
	project.provide('resultsFile', resultsFile)

	// Vitest exits on Ctrl-C before an async restore here could finish, so a separate process does it; the
	// workers die with the signal, which leaves no module instance holding stale values.
	const onSignal = (signal: NodeJS.Signals): void => {
		console.error(`${signal}: restoring the Sandbox in a separate process`)
		const child = spawn(process.execPath, [fileURLToPath(new URL('./restore.ts', import.meta.url)), snapshotFile], {
			detached: true,
			stdio: 'inherit',
			env: { ...process.env, WING_HOST: host },
		})
		child.unref()
	}
	process.once('SIGINT', onSignal)
	process.once('SIGTERM', onSignal)

	return async () => {
		process.off('SIGINT', onSignal)
		process.off('SIGTERM', onSignal)
		// The cases add the leaves they change outside the Sandbox nodes to the file.
		const outcome = await restoreSnapshot(client, loadSnapshot(snapshotFile), true)
		await client.close()
		writeReport(join(dir, `run-${stamp}`), snapshot, readResults(resultsFile), outcome)
		if (outcome.ok) {
			clearUnrestored()
			console.log('Sandbox restored and read back.')
		} else {
			console.error(`Sandbox NOT restored: ${outcome.unrestored.map((u) => u.path).join(', ')}. See the run report.`)
		}
	}
}
