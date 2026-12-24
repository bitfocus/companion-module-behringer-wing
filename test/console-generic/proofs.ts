import type { JsonValue } from '@companion-module/base'
import { text, type OscArg, type Reply } from '../console/wing-client.ts'
import { getDeskModel } from '../../src/models/index.ts'
import { WingModel } from '../../src/models/types.ts'
import { getAllVariables, variablesByPath } from '../../src/variables/index.ts'
import type { AutoCtx, CheckResult, UnattendedCheck } from './checks.ts'
import { press } from '../console/console-module.ts'
import { NativePort } from '../../src/native/native-port.ts'
import type { NodeMap } from '../../src/native/node-map.ts'
import {
	definitionOf,
	existsInModel,
	kindOf,
	modelFor,
	readsOffByOne,
	templateOf,
	textSetIsInteger,
	type Kind,
} from './classify.ts'
import { effectOf } from './effects.ts'
import type { ClassProof, FeedbackProof } from './plan.ts'
import { backArg, describe, getOnce, otherValue, pollUntil, shows, sleep, until } from './readback.ts'
import { ms, type Line } from './reporter.ts'

const SWEEP_WINDOW = 200
const FEEDBACK_TIMEOUT_MS = 2000

function emit(ctx: AutoCtx, result: CheckResult, line: Omit<Line, 'outcome'>): CheckResult {
	ctx.reporter.line({ outcome: result.outcome, ...line })
	return result
}

const NATIVE_KINDS: Record<string, readonly Kind[]> = {
	fdr: ['fader'],
	linf: ['linear'],
	logf: ['log'],
	int: ['int01', 'int-min1', 'int'],
	enum: ['enum'],
	fenum: ['floatEnum'],
	string: ['string'],
}

function nodeMapOf(ctx: AutoCtx): NodeMap | undefined {
	const port = ctx.module.host.instance.session?.port
	return port instanceof NativePort ? port.map : undefined
}

function nativeFits(path: string, type: string | undefined): boolean {
	const kind = kindOf(path)
	if (kind === 'unknown') return type !== undefined
	return type !== undefined && (NATIVE_KINDS[type] ?? []).includes(kind)
}

function shapeFits(path: string, reply: Reply): boolean {
	const kind = kindOf(path)
	const types = reply.args.map((a) => a.type).join('')
	if (kind === 'unknown') return true
	if (kind === 'enum' || kind === 'string') return types.startsWith('s')
	return reply.args.length === 3 && types.startsWith('s')
}

async function getAll(
	ctx: AutoCtx,
	paths: readonly string[],
	timeout: number,
): Promise<Map<string, Reply | undefined>> {
	const out = new Map<string, Reply | undefined>()
	let next = 0
	const worker = async (): Promise<void> => {
		while (next < paths.length) {
			const p = paths[next++]
			out.set(p, await getOnce(ctx.client, p, timeout))
		}
	}
	await Promise.all(Array.from({ length: SWEEP_WINDOW }, worker))
	return out
}

const FADE_MIN_STEPS = 3
const FADE_EARLY_MS = 200
const FADE_LATE_MS = 500

const EMULATOR_EQ_GAP = 'no EQ band leaves on most strips, though the capture of the current model has them'

/** Paths the Emulator does not answer; on a console they stay failures. */
export const KNOWN_EMULATOR_SWEEP: Record<string, string> = {
	'/ch/#/in/set/$g': 'no `$g` twin of the gain',
	'/aux/#/in/set/$g': 'no `$g` twin of the gain',
	'/ch/#/in/set/$vph': 'no `$vph` twin of the phantom power in the native tree',
	'/$ctl/cfg/$savenow': 'not in either schema',
	'/bus/#/eq/lg': 'not in either schema',
}

/** Why the Emulator does not answer `path`, when that is known; on a console the path stays a failure. */
export function emulatorPathGap(path: string): string | undefined {
	return KNOWN_EMULATOR_SWEEP[templateOf(path)] ?? (/\/eq\/[1-8lh][gfq]$/.test(path) ? EMULATOR_EQ_GAP : undefined)
}

/** Gets every path the module can set or read, never a set: the path exists and its answer fits the schema. */
export const sweep: UnattendedCheck = {
	kind: 'unattended',
	name: 'sweep',
	run: async (ctx) => {
		const start = performance.now()
		const paths = ctx.plan.sweep
		const first = await getAll(ctx, paths, 250)
		const retry = await getAll(
			ctx,
			paths.filter((p) => !first.get(p)),
			600,
		)
		const reply = (p: string): Reply | undefined => first.get(p) ?? retry.get(p)
		const unanswered = paths.filter((p) => !reply(p))
		const modelLeaves = [...new Set(paths.flatMap((p) => modelFor(p)?.leaf ?? []))]
		const models = await getAll(
			ctx,
			modelLeaves.filter((l) => !reply(l)),
			600,
		)
		const notInCurrentModel = (p: string): boolean => {
			const model = modelFor(p)
			const current = model && text(reply(model.leaf) ?? models.get(model.leaf))
			return current !== undefined && existsInModel(p, current) === false
		}
		const modelDependent = unanswered.filter(notInCurrentModel)
		const missing = unanswered.filter((p) => !modelDependent.includes(p))
		const misfit = paths.filter((p) => reply(p) && !shapeFits(p, reply(p) as Reply))
		const map = nodeMapOf(ctx)
		const unmappedAll = map ? paths.filter((p) => reply(p) && !nativeFits(p, map.definition(p)?.type)) : []
		const unmapped = unmappedAll.filter(
			(p) => !(ctx.emulator && KNOWN_EMULATOR_SWEEP[templateOf(p)]) && !notInCurrentModel(p),
		)
		const emulatorGap = (p: string): string | undefined => (ctx.emulator ? emulatorPathGap(p) : undefined)
		const failing = missing.filter((p) => !emulatorGap(p))
		const elapsed = performance.now() - start
		const answered = paths.length - unanswered.length
		const results: CheckResult[] = [
			emit(
				ctx,
				{
					id: 'sweep',
					section: 'sweep',
					protocol: ctx.protocol,
					outcome: failing.length + misfit.length + unmapped.length ? 'fail' : 'pass',
					ms: elapsed,
					note: `${answered}/${paths.length}`,
					paths: [...failing, ...misfit, ...unmapped],
				},
				{
					cells: [
						`${answered.toLocaleString('en')} of ${paths.length.toLocaleString('en')} paths answered, ${answered - misfit.length} fit the schema`,
					],
					tail: ms(elapsed),
				},
			),
		]
		const byTemplate = new Map<string, string[]>()
		const groupOf = (p: string): string => (emulatorGap(p) === EMULATOR_EQ_GAP ? 'EQ band leaves' : templateOf(p))
		for (const p of missing) byTemplate.set(groupOf(p), [...(byTemplate.get(groupOf(p)) ?? []), p])
		for (const [template, list] of byTemplate) {
			const schema = definitionOf(list[0])?.type
			const gap = emulatorGap(list[0])
			ctx.reporter.line({
				outcome: gap ? 'info' : 'fail',
				sub: true,
				cells: [`${list.length} missing`, template],
				tail: gap ? `known Emulator gap: ${gap}` : `no answer; ${schema ? `schema: ${schema}` : 'not in the schema'}`,
			})
		}
		const byModel = new Map<string, number>()
		for (const p of modelDependent) {
			const leaf = templateOf((modelFor(p) as { leaf: string }).leaf)
			byModel.set(leaf, (byModel.get(leaf) ?? 0) + 1)
		}
		for (const [leaf, n] of byModel) {
			ctx.reporter.line({
				outcome: 'info',
				sub: true,
				cells: [`${n} absent`, `in the current ${leaf}`],
				tail: 'they exist only in other models',
			})
		}
		for (const p of misfit.slice(0, 10)) {
			ctx.reporter.line({ outcome: 'fail', sub: true, cells: ['answer does not fit', p], tail: `schema: ${kindOf(p)}` })
		}
		if (map) {
			ctx.reporter.line({
				outcome: unmapped.length ? 'fail' : 'pass',
				sub: true,
				cells: [`Node Map holds ${answered - unmappedAll.length} of ${answered} answered paths with the schema's type`],
			})
		}
		const unmappedByTemplate = new Map<string, string[]>()
		for (const p of unmappedAll)
			unmappedByTemplate.set(templateOf(p), [...(unmappedByTemplate.get(templateOf(p)) ?? []), p])
		for (const [template, list] of unmappedByTemplate) {
			const type = map?.definition(list[0])?.type
			const gap = ctx.emulator ? KNOWN_EMULATOR_SWEEP[template] : undefined
			const model = notInCurrentModel(list[0]) ? modelFor(list[0]) : undefined
			ctx.reporter.line({
				outcome: gap || model ? 'info' : 'fail',
				sub: true,
				cells: [`${list.length} ${type ? `native type ${type}` : 'not in the Node Map'}`, template],
				tail: gap
					? `known Emulator gap: ${gap}`
					: model
						? `exists only in some models of ${templateOf(model.leaf)}`
						: `schema: ${kindOf(list[0])}`,
			})
		}
		return results
	},
}

function proofCells(proof: ClassProof): string[] {
	return [proof.id, proof.key, proof.path ?? '', proof.actionId ?? '']
}

/**
 * Whether `path` answers now; a path that exists only in some models of its block gets the block switched to one of
 * them first, by the runner's client. The snapshot holds the block, so the restore puts the model back.
 */
export async function reachable(ctx: AutoCtx, path: string): Promise<boolean> {
	if (ctx.quarantined.has(path)) return false
	const model = modelFor(path)
	if (model && !ctx.quarantined.has(model.leaf)) {
		const now = text(await getOnce(ctx.client, model.leaf))
		if (now !== undefined && now !== model.model) {
			ctx.client.set(model.leaf, { type: 's', value: model.model })
			await pollUntil(ctx.client, model.leaf, (r) => text(r) === model.model, 1000)
		}
	}
	return (await getOnce(ctx.client, path)) !== undefined
}

async function representative(ctx: AutoCtx, proof: ClassProof): Promise<ClassProof | undefined> {
	const all = [
		{ path: proof.path as string, actionId: proof.actionId as string, steps: proof.steps },
		...proof.alternatives,
	]
	for (const rep of all) if (await reachable(ctx, rep.path)) return { ...proof, ...rep }
	return undefined
}

/** Faults the Emulator is known to have; on a console they stay failures. */
export const KNOWN_EMULATOR_GAPS: Record<string, string> = {
	'string text': 'the Emulator keeps text longer than the leaf takes',
	'linear number $': 'no `$g` twin of the gain',
	'linear fade $': 'no `$g` twin of the gain',
	'log number': 'the Emulator has no low band frequency or Q (eq/lf, eq/lq) in any EQ model',
}

const errorText = (e: unknown): string =>
	e === undefined ? 'none' : e instanceof Error ? e.message : JSON.stringify(e)

const short = (v: string): string => (v.length > 12 ? `${v.slice(0, 5)}…(${v.length})` : v)

export async function runClassProof(ctx: AutoCtx, planned: ClassProof): Promise<CheckResult> {
	const proof = await representative(ctx, planned)
	const gap = ctx.emulator ? KNOWN_EMULATOR_GAPS[planned.key] : undefined
	if (!proof && gap) {
		return emit(
			ctx,
			{
				id: planned.id,
				section: 'actions',
				protocol: ctx.protocol,
				key: planned.key,
				outcome: 'info',
				note: `known Emulator gap: ${gap}`,
			},
			{ cells: proofCells(planned), tail: `known Emulator gap: ${gap}` },
		)
	}
	const paths = [planned.path as string, ...planned.alternatives.map((a) => a.path)]
	if (!proof && paths.every((p) => ctx.quarantined.has(p))) {
		return emit(
			ctx,
			{
				id: planned.id,
				section: 'actions',
				protocol: ctx.protocol,
				key: planned.key,
				outcome: 'skip',
				note: 'quarantined',
			},
			{ cells: proofCells(planned), tail: 'skipped: quarantined' },
		)
	}
	if (!proof) {
		return emit(
			ctx,
			{
				id: planned.id,
				section: 'actions',
				protocol: ctx.protocol,
				key: planned.key,
				actionId: planned.actionId,
				path: planned.path,
				outcome: 'fail',
				want: 'an answer',
				got: 'none',
			},
			{
				cells: proofCells(planned),
				want: `an answer on ${paths.join(', ')}`,
				got: 'none, or quarantined',
			},
		)
	}
	const path = proof.path as string
	const base = {
		id: proof.id,
		section: 'actions' as const,
		protocol: ctx.protocol,
		key: proof.key,
		actionId: proof.actionId,
		path,
	}
	const fail = (want: string, got: string | undefined, elapsed?: number): CheckResult => {
		const gap = ctx.emulator ? KNOWN_EMULATOR_GAPS[proof.key] : undefined
		if (gap)
			return emit(
				ctx,
				{ ...base, outcome: 'info', want, got, note: `known Emulator gap: ${gap}` },
				{ cells: proofCells(proof), tail: `known Emulator gap: ${gap}` },
			)
		const failed = emit(
			ctx,
			{ ...base, outcome: 'fail', want, got, ms: elapsed },
			{ cells: proofCells(proof), want, got },
		)
		if (process.env.WING_VERBOSE) {
			for (const m of ctx.module.sent.slice(sentBefore)) {
				const args = m.args.map((a) => `${a.type} ${JSON.stringify(a.value)}`).join(', ')
				ctx.reporter.line({
					outcome: 'info',
					sub: true,
					cells: [`${m.blocked ? 'blocked ' : 'sent '}${m.address} ${args}`],
				})
			}
		}
		return failed
	}
	const sentBefore = ctx.module.sent.length
	const blockedBefore = ctx.module.blocked.length
	ctx.allow([path])
	const seen: string[] = []
	const notes: string[] = []
	let total = 0
	try {
		let before = await getOnce(ctx.client, path)
		for (const step of proof.steps) {
			const want = step.expect === 'flip' ? String(text(before) === '1' ? 0 : 1) : step.expect
			const intermediate = new Set<string>()
			const fade = typeof step.options.fadeDuration === 'number' ? step.options.fadeDuration : 0
			const started = performance.now()
			await press(ctx.module, proof.actionId as string, step.options)
			const result = await pollUntil(
				ctx.client,
				path,
				(r) => shows(path, want, r),
				fade + 2000,
				(r) => intermediate.add(text(r) ?? ''),
			)
			const elapsed = performance.now() - started
			total += elapsed
			if (!result.ok) return fail(short(String(want)), describe(result.last), elapsed)
			if (readsOffByOne(path) && text(result.last) !== String(want)) {
				notes.push(`sent ${want}: text ${text(result.last)}, int ${String(result.last?.args[2]?.value)}`)
			} else if (readsOffByOne(path) && String(result.last?.args[2]?.value) !== String(want)) {
				notes.push(`sent ${want}: text ${text(result.last)}, int ${String(result.last?.args[2]?.value)}`)
			}
			if (fade > 0) {
				intermediate.delete(text(before) ?? '')
				intermediate.delete(text(result.last) ?? '')
				const steps = intermediate.size
				const late = elapsed - fade
				if (steps < FADE_MIN_STEPS || late < -FADE_EARLY_MS || late > FADE_LATE_MS)
					return fail(`a fade over ${fade} ms`, `${steps} steps seen, end ${Math.round(late)} ms late`, elapsed)
				seen.push(`${want} end ${late >= 0 ? '+' : ''}${Math.round(late)} ms`)
			} else {
				seen.push(short(String(want)))
			}
			before = result.last
		}
	} finally {
		ctx.allow([])
	}
	const blocked = ctx.module.blocked.slice(blockedBefore)
	if (blocked.length > 0) return fail(`sets only on ${path}`, `blocked ${blocked.map((b) => b.address).join(', ')}`)
	const tail = seen.join(' → ')
	const result = emit(
		ctx,
		{ ...base, outcome: 'pass', ms: total / proof.steps.length, note: [tail, ...notes].join('; ') },
		{ cells: proofCells(proof), tail: `${tail}  ${ms(total / proof.steps.length)}` },
	)
	for (const note of notes)
		ctx.reporter.line({ outcome: 'warn', sub: true, cells: [note], tail: 'text and integer disagree (issues 03, 06)' })
	return result
}

export function classProofs(proofs: readonly ClassProof[]): UnattendedCheck {
	return {
		kind: 'unattended',
		name: 'action classes',
		run: async (ctx) => {
			const results: CheckResult[] = []
			for (const proof of proofs) {
				if (proof.tier !== 'unattended') {
					results.push(
						emit(
							ctx,
							{
								id: proof.id,
								section: 'actions',
								protocol: ctx.protocol,
								key: proof.key,
								outcome: proof.tier,
								note: proof.reason,
							},
							{
								cells: [proof.id, proof.key],
								tail: `attended${proof.needs ? ` (${proof.needs})` : ''}: ${proof.reason}`,
							},
						),
					)
					continue
				}
				results.push(
					await runClassProof(ctx, proof).catch((error: unknown) =>
						emit(
							ctx,
							{
								id: proof.id,
								section: 'actions',
								protocol: ctx.protocol,
								key: proof.key,
								outcome: 'fail',
								note: String(error),
							},
							{
								cells: proofCells(proof),
								want: 'no error',
								got: error instanceof Error ? error.message : String(error),
							},
						),
					),
				)
			}
			return results
		},
	}
}

const variables = variablesByPath(getAllVariables(getDeskModel(WingModel.Compact)))

/** A change as each source sends it: over native a value is the text the console shows. */
interface Change {
	osc: OscArg
	native: string | number
}

const asChange = (arg: OscArg): Change => ({ osc: arg, native: arg.value })

/**
 * The change to another value and back for a leaf whose OSC text set is read as its integer: the OSC client sends
 * integers and the native client texts.
 */
function offByOneChanges(path: string, baseline: Reply): { there: Change; back: Change } | undefined {
	const int = baseline.args[2]?.value
	const now = text(baseline)
	if (typeof int !== 'number' || now === undefined) return undefined
	const step = Number(now) + 1 > (definitionOf(path)?.max ?? Number.POSITIVE_INFINITY) ? -1 : 1
	return {
		there: { osc: { type: 'i', value: int + step }, native: String(Number(now) + step) },
		back: { osc: { type: 'i', value: int }, native: now },
	}
}

async function sendChange(ctx: AutoCtx, source: 'osc-client' | 'native', path: string, change: Change): Promise<void> {
	if (effectOf(path) !== 'set') throw new Error(`Refused a runner set on ${path}`)
	if (source === 'osc-client') ctx.client.set(path, change.osc)
	else await ctx.native.set(path, change.native)
}

interface Heard {
	ok: boolean
	ms?: number
	variable: 'changed' | 'unchanged' | 'none'
	value: 'changed' | 're-ran'
}

async function changeAndHear(
	ctx: AutoCtx,
	source: 'osc-client' | 'native',
	path: string,
	change: Change,
	feedback: { value: JsonValue | undefined; runs: number },
	expectBack: JsonValue | undefined,
	timeout = FEEDBACK_TIMEOUT_MS,
): Promise<Heard> {
	const ids = (variables.get(path) ?? []).map((v) => v.variableId)
	const vars = ctx.module.host.variables
	const varsBefore = ids.map((id) => vars[id])
	const before = JSON.stringify(feedback.value)
	const runs = feedback.runs
	const start = performance.now()
	await sendChange(ctx, source, path, change)
	const target = expectBack === undefined ? undefined : JSON.stringify(expectBack)
	const changed = (): boolean =>
		target === undefined ? JSON.stringify(feedback.value) !== before : JSON.stringify(feedback.value) === target
	const reran = await until(() => feedback.runs > runs, timeout)
	const reranMs = performance.now() - start
	// A feedback that compares against an option re-runs without changing its value, so the wait for a change is short.
	const heard = reran === undefined ? undefined : await until(() => feedback.runs > runs && changed(), 300)
	const heardMs = performance.now() - start
	await until(() => ids.some((id, i) => vars[id] !== varsBefore[i]), ids.length && reran !== undefined ? 300 : 0)
	const variable = ids.length === 0 ? 'none' : ids.some((id, i) => vars[id] !== varsBefore[i]) ? 'changed' : 'unchanged'
	if (heard !== undefined) return { ok: true, ms: heardMs, variable, value: 'changed' }
	if (reran === undefined) return { ok: false, variable, value: 're-ran' }
	return { ok: variable !== 'unchanged', ms: reranMs, variable, value: 're-ran' }
}

async function runFeedbackProof(ctx: AutoCtx, planned: FeedbackProof): Promise<CheckResult[]> {
	const all = [
		{ path: planned.path as string, feedbackId: planned.feedbackId as string, options: planned.options ?? {} },
		...planned.alternatives,
	]
	let proof: FeedbackProof | undefined
	for (const rep of all) {
		if (await reachable(ctx, rep.path)) {
			proof = { ...planned, ...rep }
			break
		}
	}
	if (!proof && all.every((a) => ctx.quarantined.has(a.path))) {
		return [
			emit(
				ctx,
				{
					id: planned.id,
					section: 'feedbacks',
					protocol: ctx.protocol,
					key: planned.key,
					outcome: 'skip',
					note: 'quarantined',
				},
				{ cells: [planned.id, planned.key, planned.path ?? ''], tail: 'skipped: quarantined' },
			),
		]
	}
	const gap = ctx.emulator ? KNOWN_EMULATOR_GAPS[`${planned.kind} number${planned.twin ? ' $' : ''}`] : undefined
	if (!proof && gap) {
		return [
			emit(
				ctx,
				{
					id: planned.id,
					section: 'feedbacks',
					protocol: ctx.protocol,
					key: planned.key,
					outcome: 'info',
					note: `known Emulator gap: ${gap}`,
				},
				{ cells: [planned.id, planned.key, planned.path ?? ''], tail: `known Emulator gap: ${gap}` },
			),
		]
	}
	if (!proof) {
		return [
			emit(
				ctx,
				{
					id: planned.id,
					section: 'feedbacks',
					protocol: ctx.protocol,
					key: planned.key,
					outcome: 'fail',
					want: 'an answer',
					got: 'none',
				},
				{
					cells: [planned.id, planned.key, planned.path ?? ''],
					want: `an answer on ${all.map((a) => a.path).join(', ')}`,
					got: 'none, or quarantined',
				},
			),
		]
	}
	const path = proof.path as string
	const results: CheckResult[] = []
	const base = {
		id: proof.id,
		section: 'feedbacks' as const,
		protocol: ctx.protocol,
		key: proof.key,
		feedbackId: proof.feedbackId,
		path,
	}
	const placed = ctx.module.host.placeFeedback(proof.feedbackId as string, proof.options ?? {})
	try {
		const first = await until(() => placed.value !== undefined || placed.error !== undefined, 3000)
		const baseline = await getOnce(ctx.client, path)
		if (first === undefined || !baseline) {
			return [
				emit(
					ctx,
					{ ...base, outcome: 'fail', want: 'a first value', got: errorText(placed.error) },
					{
						cells: [proof.id, proof.key, path, proof.feedbackId as string],
						want: 'a first feedback value',
						got: errorText(placed.error),
					},
				),
			]
		}
		const start = placed.value
		const plain = otherValue(path, baseline)
		const changes = textSetIsInteger(path)
			? offByOneChanges(path, baseline)
			: plain && { there: asChange(plain), back: asChange(backArg(baseline)) }
		if (!changes)
			return [
				emit(
					ctx,
					{ ...base, outcome: 'skip', note: 'no other value' },
					{ cells: [proof.id, proof.key, path], tail: 'no other value to set' },
				),
			]
		const parts: string[] = []
		let outcome: CheckResult['outcome'] = 'pass'
		for (const source of ['osc-client', 'native'] as const) {
			// A console reports another OSC client's set to the Subscription holder only on the `$` twin, so over OSC
			// only the native change has to be heard.
			const required = source === 'native' || ctx.protocol === 'native'
			const timeout = required ? FEEDBACK_TIMEOUT_MS : 300
			const there = await changeAndHear(ctx, source, path, changes.there, placed, undefined, timeout)
			const back = await changeAndHear(ctx, source, path, changes.back, placed, start, timeout)
			await pollUntil(ctx.client, path, (r) => text(r) === text(baseline), 1000)
			const ok = there.ok && back.ok
			if (!ok && required) outcome = 'fail'
			const varMark = there.variable === 'none' ? '' : ` var ${there.variable === 'changed' ? '✓' : '✗'}`
			const mark = there.ok ? (there.value === 'changed' ? '✓' : '↻') : required ? '✗' : 'not heard'
			parts.push(
				`${source} fb ${mark}${there.ok ? varMark : ''}${there.ok && there.ms !== undefined ? ` ${ms(there.ms)}` : ''}`,
			)
			results.push({
				...base,
				outcome: ok ? 'pass' : required ? 'fail' : 'info',
				ms: there.ms,
				note: `${source}: ${there.value}, variable ${there.variable}`,
			})
		}
		ctx.reporter.line({
			outcome,
			cells: [proof.id, proof.key, path, proof.feedbackId as string],
			tail: parts.join('   '),
		})
		return results
	} finally {
		placed.remove()
	}
}

function feedbackGap(ctx: AutoCtx, proof: FeedbackProof): CheckResult | undefined {
	const gap = ctx.emulator ? KNOWN_EMULATOR_GAPS[`${proof.kind} number${proof.twin ? ' $' : ''}`] : undefined
	if (!gap) return undefined
	return emit(
		ctx,
		{ id: proof.id, section: 'feedbacks', protocol: ctx.protocol, key: proof.key, outcome: 'info', note: gap },
		{ cells: [proof.id, proof.key, proof.path ?? ''], tail: `known Emulator gap: ${gap}` },
	)
}

export function feedbackProofs(proofs: readonly FeedbackProof[]): UnattendedCheck {
	return {
		kind: 'unattended',
		name: 'feedback classes',
		run: async (ctx) => {
			const results: CheckResult[] = []
			for (const proof of proofs) {
				if (proof.tier !== 'unattended') {
					const outcome = proof.tier === 'observe' ? 'skip' : proof.tier
					results.push(
						emit(
							ctx,
							{
								id: proof.id,
								section: 'feedbacks',
								protocol: ctx.protocol,
								key: proof.key,
								outcome,
								note: proof.reason,
							},
							{
								cells: [proof.id, proof.key],
								tail: proof.tier === 'observe' ? `observed by the sweep: ${proof.reason}` : `attended: ${proof.reason}`,
							},
						),
					)
					continue
				}
				if (ctx.quarantined.has(proof.path as string)) {
					results.push(
						emit(
							ctx,
							{ id: proof.id, section: 'feedbacks', protocol: ctx.protocol, outcome: 'skip', note: 'quarantined' },
							{ cells: [proof.id, proof.key, proof.path as string], tail: 'skipped: quarantined' },
						),
					)
					continue
				}
				results.push(
					...(await runFeedbackProof(ctx, proof).catch((error: unknown) => [
						feedbackGap(ctx, proof) ??
							emit(
								ctx,
								{
									id: proof.id,
									section: 'feedbacks',
									protocol: ctx.protocol,
									key: proof.key,
									outcome: 'fail',
									note: String(error),
								},
								{
									cells: [proof.id, proof.key, proof.path ?? ''],
									want: 'no error',
									got: error instanceof Error ? error.message : String(error),
								},
							),
					])),
				)
				await sleep(0)
			}
			return results
		},
	}
}
