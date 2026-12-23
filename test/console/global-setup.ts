import { spawn } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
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
import { drawsGuidedScreen } from './guided-mode.ts'
import { openGuidedScreen } from './guided-screen.ts'
import { consoleProtocol } from './protocol.ts'
import { updateVerificationDoc } from './verification-doc.ts'
import { WingClient } from './wing-client.ts'

declare module 'vitest' {
	export interface ProvidedContext {
		wingHost: string
		snapshotFile: string
		resultsFile: string
		/** The guided screen's port; 0 without the screen. */
		guidedScreen: number
	}
}

export const REQUIRED_MODEL = 'wing-compact'
// The name in the Emulator's `/?` reply; the Emulator package does not export it.
const EMULATOR_NAME = 'WING-EMU'

export default async function setup(project: TestProject): Promise<() => Promise<void>> {
	const host = process.env.WING_HOST
	if (!host) throw new Error('Set WING_HOST to the console address; the console checks change values on it.')
	const protocol = consoleProtocol()
	const pending = unrestoredSnapshot()
	if (pending) throw new Error(`An earlier run left ${pending} unrestored. Run yarn test:console:restore first.`)

	const client = await WingClient.open(host)
	const identity = await readIdentity(client)
	console.log(`Console at ${host}: model ${identity.model}, firmware ${identity.firmware} (${identity.name})`)
	console.log(`The module under test runs on ${protocol === 'native' ? 'the native protocol' : 'OSC'} (WING_PROTOCOL).`)
	if (identity.model !== REQUIRED_MODEL) {
		await client.close()
		throw new Error(
			`Refusing to run: the console is ${identity.model || 'unknown'}, the checks are for ${REQUIRED_MODEL}`,
		)
	}

	console.log(
		'Disable the WING connection in Companion for this run: Companion takes the Subscription back every 9 s, and changes made meanwhile reach it instead of the module under test.',
	)

	const dir = runDirectory()
	const snapshot: Snapshot = await takeSnapshot(client, host, identity)
	const snapshotFile = saveSnapshot(snapshot, dir)
	markUnrestored(snapshotFile)
	const stamp = snapshot.takenAt.replace(/[:.]/g, '-')
	const resultsFile = join(dir, `results-${protocol}-${stamp}.jsonl`)
	console.log(`Snapshot of ${snapshot.leaves.length} paths in ${snapshotFile}`)

	project.provide('wingHost', host)
	project.provide('snapshotFile', snapshotFile)
	project.provide('resultsFile', resultsFile)
	const screen = drawsGuidedScreen()
		? await openGuidedScreen(
				`Guided console checks on ${identity.name} (${identity.model}, ${identity.firmware}) over ${protocol}. Disable the WING connection in Companion.`,
			)
		: undefined
	project.provide('guidedScreen', screen?.port ?? 0)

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
		await screen?.stop()
		// The cases add the leaves they change outside the Sandbox nodes to the file.
		const outcome = await restoreSnapshot(client, loadSnapshot(snapshotFile), true)
		await client.close()
		const results = readResults(resultsFile)
		const onConsole = snapshot.identity.name !== EMULATOR_NAME
		// The rows name no protocol, so a native-only fault would turn an OSC-verified row into a Known issue.
		const docChanges =
			onConsole && protocol === 'osc' && results.some((r) => r.docRows?.length)
				? updateDoc(results, snapshot.identity)
				: []
		writeReport(join(dir, `run-${protocol}-${stamp}`), snapshot, protocol, results, outcome, docChanges)
		if (outcome.ok) {
			clearUnrestored()
			console.log('Sandbox restored and read back.')
		} else {
			console.error(`Sandbox NOT restored: ${outcome.unrestored.map((u) => u.path).join(', ')}. See the run report.`)
		}
	}
}

const VERIFICATION_DOC = fileURLToPath(new URL('../../docs/console-verification.md', import.meta.url))

/** Rewrites docs/console-verification.md in this checkout; review the diff before committing it. */
function updateDoc(results: Parameters<typeof updateVerificationDoc>[1], identity: Snapshot['identity']): string[] {
	const { text, changes } = updateVerificationDoc(
		readFileSync(VERIFICATION_DOC, 'utf8'),
		results,
		identity,
		new Date().toISOString().slice(0, 10),
	)
	if (changes.length > 0) writeFileSync(VERIFICATION_DOC, text)
	console.log(changes.length > 0 ? `docs/console-verification.md: ${changes.join('; ')}` : 'No doc row changed.')
	return changes
}
