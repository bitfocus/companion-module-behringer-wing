import { InstanceStatus } from '@companion-module/base'
import { startEmulator, type Emulator } from '../../emulator/src/index.ts'
import { startModuleHost, type ModuleHost } from '../../test/harness/module-host.ts'
import { capturePlan, diffCaptures, openCapturer, type Capture, type Capturer, type Change } from './capture.ts'
import type { ConsoleModel } from './console.ts'
import { readDefinitions } from './definitions.ts'
import { covers, moduleSideEffects, setsOf, type SentSet } from './intent.ts'
import { openOscClient, type OscClient, type Reading } from './osc-client.ts'
import {
	planCases,
	selectCases,
	type CaseStep,
	type LiveCase,
	type Options,
	type Selected,
	type Selection,
} from './plan.ts'
import type { Sandbox } from './sandbox.ts'
import type { SnapshotStore } from './snapshot.ts'

export type CaseStatus = 'pass' | 'fail' | 'unverified'

export interface Check {
	step: string
	path: string
	before: string
	expected: string
	actual: string
	ok: boolean
}

export interface CaseResult {
	id: string
	category: LiveCase['category']
	actions: { actionId: string; name: string; options: Options; toggle?: boolean }[]
	status: CaseStatus
	reason?: string
	checks: Check[]
	/** Warnings and errors the module logged while the case ran on the console. */
	logs: string[]
	/** Reported apart from the status: whether the matching feedback showed the value afterwards. */
	feedback?: 'followed' | 'did not follow' | 'did not follow on the Emulator either'
	sideEffects?: { module: SentSet[]; console: Change[] }
	leftover?: Change[]
	durationMs: number
}

export interface RunResult {
	cases: CaseResult[]
	skipped: { id: string; category: LiveCase['category']; actions: string[]; reason: string }[]
	restore: { ok: boolean; failed: string[] }
	capture?: { methods: Record<string, string>; leaves: number }
	aborted: boolean
	durationMs: number
}

export interface RunOptions {
	target: { host: string; port: number }
	model: ConsoleModel
	sandbox: Sandbox
	selection: Selection
	/** On disk for a console, so `--restore` works after a hard kill; absent, the snapshot stays in memory. */
	snapshots?: SnapshotStore
	setPaceMs?: number
	getTimeoutMs?: number
	getRetries?: number
	signal?: AbortSignal
	onCase?: (result: CaseResult) => void
}

/** Upper bound for the module's 20 ms message debounce and a reply on a local network; waits end once their condition holds. */
const SETTLE_MS = 150
/** Keeps a read-back that does not match yet from flooding the console with Gets. */
const READ_BACK_GAP_MS = 10

const sleep = async (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

async function startHost(port: number, host: string, model: ConsoleModel): Promise<ModuleHost> {
	const moduleHost = await startModuleHost({
		consolePort: port,
		consoleHost: host,
		// Variables are not checked yet, so their prefetch would only add load on the console.
		config: { model: model as never, prefetchVariablesOnStartup: false },
		passTime: sleep,
		deviceDetector: false,
	})
	await moduleHost.until(() => moduleHost.status.status === InstanceStatus.Ok, { timeout: 10_000 })
	return moduleHost
}

function parseNumber(text: string): number | undefined {
	const trimmed = text.trim()
	if (trimmed === '-oo') return -Infinity
	const kilo = /^(\d+)k(\d*)$/.exec(trimmed)
	if (kilo) return Number(`${kilo[1]}.${kilo[2] || '0'}`) * 1000
	const parsed = Number(trimmed)
	return trimmed === '' || Number.isNaN(parsed) ? undefined : parsed
}

/** The console rounds its ascii text, so numbers match within the last printed digit. */
export function sameValue(expected: string, actual: string): boolean {
	if (expected === actual) return true
	const [a, b] = [parseNumber(expected), parseNumber(actual)]
	if (a === undefined || b === undefined) return false
	if (a === b) return true
	return Math.abs(a - b) <= Math.max(0.051, Math.abs(a) * 0.005)
}

const fadeOf = (step: CaseStep): number =>
	typeof step.options.fadeDuration === 'number' ? step.options.fadeDuration : 0

const isSet = (entry: { direction: string; address: string; args: unknown[] }): boolean =>
	entry.direction === 'in' && entry.args.length > 0 && entry.address !== '/?' && !entry.address.startsWith('/*')

interface Oracle {
	emulator: Emulator
	host: ModuleHost
}

/** Returns the Emulator to its startup state with `seed` laid over it; its module re-reads every changed path, since a reset sends no event. */
async function resetOracle(oracle: Oracle, seed: Reading[] = []): Promise<void> {
	const changed = new Set(Object.keys(oracle.emulator.state()))
	oracle.emulator.reset()
	for (const reading of seed) {
		oracle.emulator.edit(reading.path, reading.ascii)
		changed.add(reading.path)
	}
	await Promise.all([...changed].map(async (path) => oracle.host.instance.stateHandler?.getAndWait(path)))
}

/** True when `predicate` held within `timeoutMs`. */
async function waitFor(host: ModuleHost, predicate: () => boolean, timeoutMs: number): Promise<boolean> {
	return host.until(predicate, { timeout: timeoutMs }).then(
		() => true,
		() => false,
	)
}

/** Waits for the console's answer to a Get of every path the module sent a Get (or with `sets`, a Set) for since `from`. */
async function answered(host: ModuleHost, from: number, sets: boolean): Promise<void> {
	const paths = new Set(
		host.sent
			.slice(from)
			.filter((command) => (command.argument !== undefined) === sets)
			.map((command) => command.address),
	)
	await Promise.all([...paths].map(async (path) => host.instance.stateHandler?.getAndWait(path)))
}

/** Returns once the console has answered a Get for every path the press set, so it and the module's state show the Sets. */
async function press(host: ModuleHost, step: CaseStep, options: Options): Promise<string | undefined> {
	const placedFrom = host.sent.length
	const placed = host.placeAction(step.actionId, options)
	// In Companion an action is placed long before it is pressed, so the state its subscribe asks for is there.
	await answered(host, placedFrom, false)
	const pressedFrom = host.sent.length
	try {
		await placed.press()
	} catch (error) {
		return error instanceof Error ? error.message : String(error)
	}
	// A fade's Sets go out on the module's timer after the press returns.
	await waitFor(host, () => !host.instance.transitions.isRunning(), fadeOf(step) + SETTLE_MS)
	// The console handles one client's messages in order, so the Get's answer comes after the Set took effect.
	await answered(host, pressedFrom, true)
	return undefined
}

/** Gets the path until it matches, since a console may apply a Set after answering an earlier Get. */
async function readBack(client: OscClient, path: string, expected: string): Promise<string> {
	const deadline = Date.now() + SETTLE_MS
	for (;;) {
		const actual = await client.get(path).then(
			(r) => r.ascii,
			() => '(no reply)',
		)
		if (sameValue(expected, actual) || Date.now() >= deadline) return actual
		await sleep(READ_BACK_GAP_MS)
	}
}

interface Discovered {
	paths: string[]
	unknown: string[]
	sideEffects: SentSet[]
}

/** The paths a case sets, found by pressing it on the Emulator from its startup state. */
async function discoverPaths(oracle: Oracle, planned: LiveCase): Promise<Discovered> {
	await resetOracle(oracle)
	const seen = new Set<string>()
	const stop = oracle.emulator.onLog((entry) => {
		if (isSet(entry)) seen.add(entry.address)
	})
	const sentFrom = oracle.host.sent.length
	for (const step of planned.steps) await press(oracle.host, step, withDelta(step, 1))
	stop()
	const sideEffects = moduleSideEffects(setsOf(oracle.host.sent.slice(sentFrom)), planned.intent!)
	const paths: string[] = []
	const unknown: string[] = []
	for (const path of seen) {
		try {
			oracle.emulator.get(path)
			paths.push(path)
		} catch {
			// `/$ctl/lib` and similar nodes are asked for by the module, not set
			if (oracle.emulator.children(path) === undefined) unknown.push(path)
		}
	}
	return { paths, unknown, sideEffects }
}

function withDelta(step: CaseStep, sign: number): Options {
	if (!step.delta) return step.options
	return { ...step.options, [step.delta.option]: sign * step.delta.magnitude }
}

/** Away from the nearer end: an Adjust that clamps cannot be undone exactly. */
function deltaSign(before: string | undefined): number {
	const value = before === undefined ? undefined : parseNumber(before)
	return value !== undefined && value > 0 ? -1 : 1
}

/** Why a known value, Toggle, Toggle sequence on the Emulator does not show a flip and a flip back, if it does not. */
export function toggleProblem(values: Map<string, string>[]): string | undefined {
	const [known, first, second] = values
	if (!known || !first || !second) return 'the Toggle case did not run all three steps'
	const same = (a: Map<string, string>, b: Map<string, string>): boolean =>
		[...a].every(([path, value]) => b.get(path) === value)
	if (same(known, first)) return 'the first Toggle changed nothing on the Emulator'
	if (!same(known, second)) return 'the second Toggle did not bring the value back on the Emulator'
	return undefined
}

interface Expectation {
	steps: { step: CaseStep; options: Options; values: Map<string, string> }[]
	error?: string
	/** A feedback that stays false on the Emulator too is a wrong match, not a finding about the console. */
	feedback?: { options: Options; onEmulator: boolean }
}

/** Presses the case on the Emulator, seeded with the console's values, and keeps what each step left on each path. */
async function expectOnOracle(oracle: Oracle, planned: LiveCase, readings: Reading[]): Promise<Expectation> {
	const sign = deltaSign(readings[0]?.ascii)
	const pressAll = async (firstOptions?: Options): Promise<Expectation> => {
		await resetOracle(oracle, readings)
		const steps: Expectation['steps'] = []
		for (const [index, step] of planned.steps.entries()) {
			const options = index === 0 && firstOptions ? firstOptions : withDelta(step, sign)
			const error = await press(oracle.host, step, options)
			if (error) return { steps, error }
			const values = new Map(readings.map((r) => [r.path, oracle.emulator.get(r.path).ascii]))
			steps.push({ step, options, values })
		}
		return { steps }
	}
	let expectation = await pressAll()
	const onlyStep = planned.steps.length === 1 ? planned.steps[0] : undefined
	const changedNothing = readings.every((r) => expectation.steps[0]?.values.get(r.path) === r.ascii)
	if (!expectation.error && onlyStep?.alternative && changedNothing) expectation = await pressAll(onlyStep.alternative)

	const pressed = expectation.steps.at(-1)?.options
	if (planned.feedback && pressed && !expectation.error) {
		const options = { ...planned.feedback.options }
		for (const key of Object.keys(options)) {
			if (!(key in pressed)) continue
			const value = pressed[key]
			options[key] = Array.isArray(value) && !Array.isArray(options[key]) ? value[0] : value
		}
		const placed = oracle.host.placeFeedback(planned.feedback.feedbackId, options)
		await waitFor(oracle.host, () => placed.value === true, SETTLE_MS * 2)
		expectation.feedback = { options, onEmulator: placed.value === true }
	}
	return expectation
}

/** The plan `--list` prints: the module's definitions for the model come from a module on a throwaway Emulator. */
export async function planOnly(model: ConsoleModel, sandbox: Sandbox, selection: Selection): Promise<Selected> {
	const emulator = await startEmulator({ model })
	try {
		const moduleHost = await startHost(emulator.port, '127.0.0.1', model)
		try {
			return selectCases(planCases(readDefinitions(moduleHost.instance), sandbox), selection)
		} finally {
			await moduleHost.stop()
		}
	} finally {
		await emulator.stop()
	}
}

export async function runLive(options: RunOptions): Promise<RunResult> {
	options.snapshots?.assertNonePending()
	const started = Date.now()
	const aborted = (): boolean => options.signal?.aborted === true

	const oracleEmulator = await startEmulator({ model: options.model })
	let oracleHost: ModuleHost | undefined
	let target: ModuleHost | undefined
	let client: OscClient | undefined
	let sandbox: SandboxState | undefined
	const snapshot = new Map<string, Reading>()
	const cases: CaseResult[] = []
	let restore: RunResult['restore'] = { ok: true, failed: [] }
	let skipped: RunResult['skipped'] | undefined
	let capture: RunResult['capture']

	try {
		oracleHost = await startHost(oracleEmulator.port, '127.0.0.1', options.model)
		const oracle: Oracle = { emulator: oracleEmulator, host: oracleHost }
		const selected = selectCases(planCases(readDefinitions(oracleHost.instance), options.sandbox), options.selection)
		skipped = selected.skipped.map(({ case: c, reason }) => ({
			id: c.id,
			category: c.category,
			actions: c.steps.map((s) => s.actionId),
			reason,
		}))

		const discovered = new Map<string, Discovered>()
		for (const planned of selected.run) discovered.set(planned.id, await discoverPaths(oracle, planned))
		await resetOracle(oracle)

		client = await openOscClient({
			host: options.target.host,
			port: options.target.port,
			setPaceMs: options.setPaceMs,
			timeoutMs: options.getTimeoutMs,
			retries: options.getRetries,
		})
		const declared = selected.run.flatMap((c) => [...(c.intent?.sets ?? []), ...discovered.get(c.id)!.paths])
		const capturer = openCapturer(client, capturePlan(options.sandbox, declared))
		const baseline = await capturer.capture()
		const unreadable = new Set<string>()
		const allPaths = [...new Set([...discovered.values()].flatMap((d) => d.paths))]
		const read = await client.getMany(allPaths)
		for (const path of allPaths) {
			const reading = read.get(path)
			if (reading) snapshot.set(path, reading)
			else unreadable.add(path)
		}
		const source = new Map([...baseline, ...snapshot])
		sandbox = { capturer, baseline, before: baseline, source }
		capture = { methods: Object.fromEntries(capturer.methods), leaves: baseline.size }
		options.snapshots?.save({
			host: options.target.host,
			port: options.target.port,
			takenAt: new Date().toISOString(),
			readings: [...source.values()],
		})

		target = await startHost(options.target.port, options.target.host, options.model)

		for (const planned of selected.run) {
			if (aborted()) break
			const ran = await runCase(
				planned,
				discovered.get(planned.id)!,
				unreadable,
				snapshot,
				oracle,
				target,
				client,
				sandbox,
			)
			sandbox.before = ran.next
			cases.push(ran.result)
			options.onCase?.(ran.result)
		}
	} finally {
		if (client) {
			const failed = new Set<string>()
			for (const reading of snapshot.values()) {
				if (!(await client.restore(reading))) failed.add(reading.path)
			}
			if (sandbox) {
				const { left } = await putBack(client, sandbox)
				for (const change of left) failed.add(change.path)
			}
			restore = { ok: failed.size === 0, failed: [...failed] }
			if (restore.ok) options.snapshots?.markRestored()
			await client.close()
		}
		await target?.stop()
		await oracleHost?.stop()
		await oracleEmulator.stop()
	}
	return {
		cases,
		skipped: skipped ?? [],
		restore,
		...(capture && { capture }),
		aborted: aborted(),
		durationMs: Date.now() - started,
	}
}

interface SandboxState {
	capturer: Capturer
	baseline: Capture
	before: Capture
	source: Map<string, Reading>
}

/** Sets differing leaves back to the baseline, twice at most. */
async function putBack(client: OscClient, sandbox: SandboxState): Promise<{ next: Capture; left: Change[] }> {
	let now = await sandbox.capturer.capture()
	for (let attempt = 0; attempt < 2; attempt++) {
		const changes = diffCaptures(sandbox.baseline, now)
		if (changes.length === 0) break
		for (const change of changes) {
			const reading = sandbox.source.get(change.path)
			if (reading) await client.restore(reading)
		}
		now = await sandbox.capturer.capture()
	}
	return { next: now, left: diffCaptures(sandbox.baseline, now) }
}

async function runCase(
	planned: LiveCase,
	discovered: Discovered,
	unreadable: Set<string>,
	snapshot: Map<string, Reading>,
	oracle: Oracle,
	target: ModuleHost,
	client: OscClient,
	sandbox: SandboxState,
): Promise<{ result: CaseResult; next: Capture }> {
	const started = Date.now()
	const base = {
		id: planned.id,
		category: planned.category,
		actions: planned.steps.map((s) => ({
			actionId: s.actionId,
			name: s.name,
			options: s.options,
			...(s.toggle && { toggle: true }),
		})),
		checks: [] as Check[],
		logs: [] as string[],
	}
	const done = (status: CaseStatus, reason?: string, extra: Partial<CaseResult> = {}): CaseResult => ({
		...base,
		status,
		...(reason && { reason }),
		...extra,
		durationMs: Date.now() - started,
	})
	const unpressed = (status: CaseStatus, reason: string, extra: Partial<CaseResult> = {}) => ({
		result: done(status, reason, extra),
		next: sandbox.before,
	})

	if (discovered.sideEffects.length > 0) {
		return unpressed('fail', `side effect (module) on the Emulator: ${pathsOf(discovered.sideEffects)}`, {
			sideEffects: { module: discovered.sideEffects, console: [] },
		})
	}
	if (discovered.unknown.length > 0) {
		return unpressed('unverified', `the Emulator does not know ${discovered.unknown.join(', ')}`)
	}
	if (discovered.paths.length === 0) return unpressed('unverified', 'the action set nothing on the Emulator')
	const missing = discovered.paths.filter((p) => unreadable.has(p))
	if (missing.length > 0) return unpressed('unverified', `the console did not answer for ${missing.join(', ')}`)

	const readings = discovered.paths.map((p) => snapshot.get(p)!)
	const expectation = await expectOnOracle(oracle, planned, readings)
	if (expectation.error) return unpressed('fail', `the press threw on the Emulator: ${expectation.error}`)
	const toggled = planned.toggle ? toggleProblem(expectation.steps.map((s) => s.values)) : undefined
	if (toggled) return unpressed('fail', toggled)

	const intent = planned.intent!
	const sync = async (paths: string[]): Promise<void> => {
		await Promise.all(paths.map(async (path) => target.instance.stateHandler?.getAndWait(path)))
	}
	await sync(discovered.paths)
	const logStart = target.logs.length
	const sentFrom = target.sent.length
	let result: CaseResult
	let changed: Change[]
	try {
		let failure: string | undefined
		for (const { step, options, values } of expectation.steps) {
			const error = await press(target, step, options)
			if (error) {
				failure = `the press threw: ${error}`
				break
			}
			for (const reading of readings) {
				const expected = values.get(reading.path)!
				const actual = await readBack(client, reading.path, expected)
				base.checks.push({
					step: step.actionId,
					path: reading.path,
					before: reading.ascii,
					expected,
					actual,
					ok: sameValue(expected, actual),
				})
			}
		}
		base.logs.push(
			...target.logs
				.slice(logStart)
				.filter((l) => l.level === 'warn' || l.level === 'error')
				.map((l) => `${l.level}: ${l.message}`),
		)

		let feedback: CaseResult['feedback']
		if (planned.feedback && expectation.feedback && !failure) {
			if (expectation.feedback.onEmulator) {
				const placed = target.placeFeedback(planned.feedback.feedbackId, expectation.feedback.options)
				await waitFor(target, () => placed.value === true, SETTLE_MS * 2)
				feedback = placed.value === true ? 'followed' : 'did not follow'
			} else feedback = 'did not follow on the Emulator either'
		}

		const moduleEffects = moduleSideEffects(setsOf(target.sent.slice(sentFrom)), intent)
		changed = diffCaptures(sandbox.before, await sandbox.capturer.capture())
		const consoleEffects = changed.filter((c) => !covers(intent, c.path))

		const problems: string[] = []
		if (failure) problems.push(failure)
		const wrong = base.checks.filter((c) => !c.ok)
		if (wrong.length > 0) problems.push(`${wrong.length} read-back(s) differ from the Emulator`)
		if (moduleEffects.length > 0) problems.push(`side effect (module): ${pathsOf(moduleEffects)}`)
		if (consoleEffects.length > 0) problems.push(`side effect (console): ${pathsOf(consoleEffects)}`)
		if (base.logs.length > 0) problems.push('the module logged a warning or error')
		const extra: Partial<CaseResult> = {
			...(feedback && { feedback }),
			...((moduleEffects.length > 0 || consoleEffects.length > 0) && {
				sideEffects: { module: moduleEffects, console: consoleEffects },
			}),
		}
		result = problems.length > 0 ? done('fail', problems.join('; '), extra) : done('pass', undefined, extra)
	} finally {
		for (const reading of readings) await client.restore(reading)
		await sync(discovered.paths)
	}
	const { next, left } = await putBack(client, sandbox)
	await sync(changed.map((c) => c.path))
	if (left.length > 0) result.leftover = left
	return { result, next }
}

const pathsOf = (list: { path: string }[]): string => list.map((each) => each.path).join(', ')
