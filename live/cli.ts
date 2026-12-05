/* eslint-disable n/no-process-exit -- a CLI quits on a refusal and on a second Ctrl-C */
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { loadSchema } from '../schema/definitions.ts'
import { startEmulator, type Emulator } from '../emulator/src/index.ts'
import {
	checkConsole,
	discoverConsoles,
	parseIdentity,
	type ConsoleIdentity,
	type ConsoleModel,
} from './src/console.ts'
import { confirmOutputsOff } from './src/confirm.ts'
import { openOscClient } from './src/osc-client.ts'
import { formatCaseLine, formatPlan, summarize, writeReport, type Report } from './src/report.ts'
import { planOnly, runLive } from './src/run.ts'
import { loadSandbox } from './src/sandbox.ts'
import { openSnapshotStore } from './src/snapshot.ts'
import { docOutcomes, updateVerificationDoc } from './src/verification-doc.ts'

// The module's debounced timers can still log after a host has stopped; that would land on the terminal.
globalThis.COMPANION_LOGGER = () => {}

const ROOT = new URL('..', import.meta.url).pathname
const RUNS_DIR = join(ROOT, '.scratch', 'live-runs')
const DOC = join(ROOT, 'docs', 'console-verification.md')

const HELP = `yarn live [options]

Runs the module's actions against a WING through the real module, reads every result back over OSC,
and puts the console back as it was. See live/README.md.

  --emulator            run against a local Emulator instead of a console
  --host <ip>           the console; without it, the console that answers a broadcast
  --port <n>            OSC port (default 2223)
  --model <m>           full, compact or rack; refuses a console of another model
  --only <glob>         case ids to run, such as 'set-fader*' (repeatable)
  --category <c>        common, osc, channel, matrix, usbplayer, cards, config, control, io, fx (repeatable)
  --sandbox <file>      JSON with the Sandbox fields to change (see live/README.md)
  --pace <ms>           wait after each Set (default 50)
  --get-timeout <ms>    per Get try (default 300)
  --get-retries <n>     extra tries per Get (default 3)
  --list                print the plan and exit; contacts no console
  --restore             put back the snapshot a killed run left
  --yes                 skip the Enter confirmation that the outputs are off (console runs only)
  --update-doc          write the results into docs/console-verification.md (console runs only)
  --help`

function moduleCommit(): string {
	try {
		const commit = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).trim()
		const dirty = execFileSync('git', ['status', '--porcelain'], { cwd: ROOT, encoding: 'utf8' }).trim() !== ''
		return dirty ? `${commit}-dirty` : commit
	} catch {
		return 'unknown'
	}
}

function fail(message: string): never {
	console.error(message)
	process.exit(2)
}

async function restoreLeftover(): Promise<number> {
	const store = openSnapshotStore(RUNS_DIR)
	const snapshot = store.pending()
	if (!snapshot) {
		console.log('No snapshot is waiting to be restored.')
		return 0
	}
	console.log(
		`Restoring ${snapshot.readings.length} paths on ${snapshot.host}:${snapshot.port} from ${snapshot.takenAt}`,
	)
	const client = await openOscClient({ host: snapshot.host, port: snapshot.port })
	const failed: string[] = []
	const current = await client.getMany(snapshot.readings.map((reading) => reading.path))
	for (const reading of snapshot.readings) {
		if (current.get(reading.path)?.ascii === reading.ascii) continue
		if (!(await client.restore(reading))) failed.push(reading.path)
	}
	await client.close()
	if (failed.length > 0) {
		console.error(`Not restored: ${failed.join(', ')}. The snapshot stays at ${store.file}.`)
		return 1
	}
	store.markRestored()
	console.log('Restored and verified.')
	return 0
}

async function findConsole(host: string | undefined, port: number): Promise<ConsoleIdentity> {
	let address = host
	if (!address) {
		const found = await discoverConsoles()
		if (found.length === 0) fail('No console answered the broadcast. Name one with --host.')
		if (found.length > 1)
			fail(
				`Several consoles answered: ${found.map((c) => `${c.address} (${c.name})`).join(', ')}. Pick one with --host.`,
			)
		address = found[0].address
	}
	const client = await openOscClient({ host: address, port })
	try {
		const identity = parseIdentity(await client.identity())
		if (!identity) fail(`${address}:${port} did not answer like a WING.`)
		return { ...identity, address }
	} finally {
		await client.close()
	}
}

async function main(): Promise<number> {
	const { values } = parseArgs({
		options: {
			emulator: { type: 'boolean' },
			host: { type: 'string' },
			port: { type: 'string' },
			model: { type: 'string' },
			only: { type: 'string', multiple: true },
			category: { type: 'string', multiple: true },
			sandbox: { type: 'string' },
			pace: { type: 'string' },
			'get-timeout': { type: 'string' },
			'get-retries': { type: 'string' },
			list: { type: 'boolean' },
			restore: { type: 'boolean' },
			'update-doc': { type: 'boolean' },
			yes: { type: 'boolean' },
			help: { type: 'boolean' },
		},
	})
	if (values.help) {
		console.log(HELP)
		return 0
	}
	if (values.restore) return restoreLeftover()

	const model = values.model as ConsoleModel | undefined
	if (model && !['full', 'compact', 'rack'].includes(model)) fail(`Unknown model ${model}`)
	if (values['update-doc'] && values.emulator)
		fail('--update-doc records console checks; an Emulator run does not count.')
	const sandbox = loadSandbox(values.sandbox)
	const selection = {
		...(values.only && { only: values.only }),
		...(values.category && { category: values.category }),
	}

	if (values.list) {
		const { run, skipped } = await planOnly(model ?? 'compact', sandbox, selection)
		console.log(formatPlan(run, skipped))
		return 0
	}

	const snapshots = values.emulator ? undefined : openSnapshotStore(RUNS_DIR)
	try {
		snapshots?.assertNonePending()
	} catch (error) {
		fail((error as Error).message)
	}

	const port = Number(values.port ?? 2223)
	let emulator: Emulator | undefined
	let identity: ConsoleIdentity
	if (values.emulator) {
		emulator = await startEmulator({ model: model ?? 'compact' })
		const client = await openOscClient({ host: '127.0.0.1', port: emulator.port })
		identity = parseIdentity(await client.identity())!
		await client.close()
		identity = { ...identity, address: '127.0.0.1' }
	} else {
		identity = await findConsole(values.host, port)
	}
	const check = checkConsole(identity, model, loadSchema().header.firmware)
	if (!check.ok) fail(check.reason)
	for (const warning of check.warnings) console.warn(`Warning: ${warning}`)
	const consoleModel = identity.model!
	if (!values.emulator) {
		await confirmOutputsOff({ yes: values.yes === true, input: process.stdin, output: process.stdout }).catch(
			(error: Error) => fail(error.message),
		)
	}

	const settings = {
		sandbox,
		selection,
		setPaceMs: Number(values.pace ?? 50),
		getTimeoutMs: Number(values['get-timeout'] ?? 300),
		getRetries: Number(values['get-retries'] ?? 3),
	}
	console.log(
		`Live Run on ${identity.modelName} "${identity.name}" at ${identity.address}, firmware ${identity.firmware}${values.emulator ? ' (Emulator)' : ''}`,
	)

	const controller = new AbortController()
	const stop = (): void => {
		if (controller.signal.aborted) {
			console.error(`Stopped hard. Run \`yarn live --restore\` to put the console back.`)
			process.exit(130)
		}
		console.error('Stopping after this case and restoring; press Ctrl-C again to quit at once.')
		controller.abort()
	}
	process.on('SIGINT', stop)
	process.on('SIGTERM', stop)
	process.on('uncaughtException', (error) => {
		console.error('Unexpected error, restoring:', error)
		controller.abort()
	})

	const startedAt = new Date().toISOString()
	const result = await runLive({
		target: { host: emulator ? '127.0.0.1' : identity.address, port: emulator ? emulator.port : port },
		model: consoleModel,
		sandbox,
		selection,
		snapshots,
		setPaceMs: settings.setPaceMs,
		getTimeoutMs: settings.getTimeoutMs,
		getRetries: settings.getRetries,
		signal: controller.signal,
		onCase: (c) => console.log(formatCaseLine(c)),
	})
	await emulator?.stop()

	const report: Report = {
		meta: {
			target: emulator ? 'emulator' : 'console',
			console: identity,
			moduleCommit: moduleCommit(),
			startedAt,
			settings,
		},
		result,
	}
	if (values['update-doc']) {
		const updated = updateVerificationDoc(readFileSync(DOC, 'utf8'), docOutcomes(result.cases), {
			model: consoleModel,
			firmware: identity.firmware,
		})
		writeFileSync(DOC, updated.markdown)
		execFileSync(join(ROOT, 'node_modules', '.bin', 'prettier'), ['--write', DOC], { stdio: 'ignore' })
		report.doc = { changes: updated.changes, unmatched: updated.unmatched }
		console.log(`Updated ${updated.changes.length} rows in docs/console-verification.md`)
	}
	const written = writeReport(RUNS_DIR, report)
	console.log(summarize(result))
	console.log(`Report: ${written.markdown}`)
	return result.restore.ok && result.cases.every((c) => c.status !== 'fail') ? 0 : 1
}

process.exitCode = await main()
