import type { CompanionOptionValues } from '@companion-module/base'
import { numeric, text, type Reply } from '../console/wing-client.ts'
import type { AutoCtx, CheckResult, UnattendedCheck } from './checks.ts'
import { definitionOf, FLOAT_KINDS, kindOf, modelFor, readsOffByOne, SWAP_LEAF, templateOf } from './classify.ts'
import { isSet } from './module.ts'
import type { DirectPress, PressCandidate } from './plan.ts'
import { normalize } from '../console/console-module.ts'
import { afterSent, emulatorPathGap, KNOWN_EMULATOR_GAPS, noPreamp, reachable } from './proofs.ts'
import { sourceLeaves } from './preamp.ts'
import { describe, getOnce, otherValue, POLL_MS, pollUntil, shows, sleep, until } from './readback.ts'
import { ms, type Line } from './reporter.ts'

const FADE_MS = 150
const BATCH = 12
const SETTLE_MS = 50
const CACHE_TIMEOUT_MS = 1000

type Want = number | string

interface Done {
	result: CheckResult
	line: Omit<Line, 'outcome'>
}

function wantOf(path: string, reply: Reply | undefined): Want | undefined {
	const kind = kindOf(path)
	if (FLOAT_KINDS.includes(kind) || kind === 'floatEnum' || readsOffByOne(path)) return numeric(reply)
	return text(reply)
}

const flip = (reply: Reply | undefined): string => (text(reply) === '1' ? '0' : '1')

const short = (v: Want | undefined): string => {
	const s = typeof v === 'number' ? String(Math.round(v * 100) / 100) : (v ?? '?')
	return s.length > 12 ? `${s.slice(0, 9)}…` : s
}

// The text gap is about text longer than the leaf takes, which a press never sends.
const PRESS_KEY_GAPS = Object.entries(KNOWN_EMULATOR_GAPS).filter(([key]) => key !== 'string text')

// Open console check: whether the console's native tree, and so the module's Node Map, follows the pan link.
const NATIVE_EMULATOR_GAPS: Record<string, string> = {
	'/ch/#/send/#/pan': "a send's pan is read-only in the native tree, so the module drops the set",
	'/aux/#/send/#/pan': "a send's pan is read-only in the native tree, so the module drops the set",
}

function nativeEmulatorGap(dp: DirectPress): string | undefined {
	const template = dp.paths.map(templateOf).find((t) => NATIVE_EMULATOR_GAPS[t])
	return template && NATIVE_EMULATOR_GAPS[template]
}

function emulatorGap(ctx: AutoCtx, dp: DirectPress): string | undefined {
	if (!ctx.emulator) return undefined
	for (const p of dp.paths) if (emulatorPathGap(p)) return emulatorPathGap(p)
	const native = ctx.protocol === 'native' ? nativeEmulatorGap(dp) : undefined
	return native ?? PRESS_KEY_GAPS.find(([key]) => dp.keys.includes(key))?.[1]
}

// A send's pan is read-only while its pan link is on.
const PRECONDITIONS: readonly { path: RegExp; leaf: (path: string) => string; value: string }[] = [
	{ path: /\/send\/[^/]+\/pan$/, leaf: (p) => p.replace(/pan$/, 'plink'), value: '0' },
]

export function preconditions(dp: DirectPress): { leaf: string; value: string }[] {
	return dp.paths.flatMap((p) =>
		PRECONDITIONS.filter((c) => c.path.test(p)).map((c) => ({ leaf: c.leaf(p), value: c.value })),
	)
}

async function meetPreconditions(ctx: AutoCtx, dp: DirectPress): Promise<string | undefined> {
	for (const { leaf, value } of preconditions(dp)) {
		if (text(await getOnce(ctx.client, leaf)) === value) continue
		ctx.client.set(leaf, { type: 's', value })
		if (!(await pollUntil(ctx.client, leaf, (r) => text(r) === value, 1000)).ok) return leaf
	}
	return undefined
}

/** A step a little away from the value now, towards the middle of the range, so the adjust stays inside it. */
function smallStep(path: string, reply: Reply | undefined): number {
	const kind = kindOf(path)
	const d = definitionOf(path)
	const n = numeric(reply) ?? 0
	if (kind === 'fader') return n > -10 ? -3 : 3
	const min = Math.min(d?.min ?? 0, d?.max ?? 1)
	const max = Math.max(d?.min ?? 0, d?.max ?? 1)
	const size = kind === 'linear' || kind === 'log' ? Math.max(1, Math.round((max - min) / 10)) : 1
	return n > (min + max) / 2 ? -size : size
}

function withStep(
	dp: DirectPress,
	options: CompanionOptionValues,
	before: Map<string, Reply | undefined>,
): CompanionOptionValues {
	if (!dp.step || typeof options[dp.step] !== 'number') return options
	return { ...options, [dp.step]: smallStep(dp.paths[0], before.get(dp.paths[0])) }
}

function moduleShows(ctx: AutoCtx, path: string, want: Want | undefined): boolean {
	const held = ctx.module.host.instance.desk.state.get(path) as Reply['args'] | undefined
	if (!held || held.length === 0) return false
	// Over native the state holds one value where an OSC Get answers text, raw and value.
	const args: Reply['args'] =
		held.length === 1 && typeof held[0].value === 'number'
			? [{ type: 's', value: String(held[0].value) }, { type: 'f', value: 0 }, held[0]]
			: held
	return want === undefined || shows(path, want, { address: path, args })
}

/**
 * Places the action, waits until the module's state shows what the console shows on each path, then presses. An
 * adjust, a store and an undo start from that state.
 */
async function pressFromState(
	ctx: AutoCtx,
	actionId: string,
	options: CompanionOptionValues,
	shown: ReadonlyMap<string, Reply | undefined> = new Map(),
): Promise<void> {
	const placed = ctx.module.host.placeAction(actionId, normalize(ctx.module.host, actionId, options))
	await ctx.module.host.catchUp()
	const wants = [...shown].map(([path, reply]) => [path, wantOf(path, reply)] as const)
	await until(() => wants.every(([path, want]) => moduleShows(ctx, path, want)), CACHE_TIMEOUT_MS)
	await placed.press()
}

async function press(ctx: AutoCtx, actionId: string, options: CompanionOptionValues): Promise<void> {
	await pressFromState(ctx, actionId, options)
}

function where(dp: DirectPress): string {
	return dp.paths.length > 1 ? `${dp.paths[0]} +${dp.paths.length - 1}` : dp.paths[0]
}

function withFade(options: CompanionOptionValues): CompanionOptionValues {
	return 'fadeDuration' in options ? { ...options, fadeDuration: FADE_MS } : options
}

function sentOn(ctx: AutoCtx, path: string, from: number): Want[] {
	return ctx.module.sent
		.slice(from)
		.filter((m) => m.address === path && !m.blocked && isSet(m.args))
		.map((m) => m.args[0].value)
}

async function settled(ctx: AutoCtx, paths: readonly string[], from: number, fade: number): Promise<void> {
	const start = performance.now()
	const count = (): number => paths.reduce((n, p) => n + sentOn(ctx, p, from).length, 0)
	let last = count()
	let quietSince = performance.now()
	while (performance.now() - start < fade + 2000) {
		await sleep(POLL_MS)
		const now = count()
		if (now !== last) {
			last = now
			quietSince = performance.now()
		} else if (now > 0 && performance.now() - quietSince >= SETTLE_MS && performance.now() - start >= fade + SETTLE_MS)
			return
	}
}

async function readBack(
	ctx: AutoCtx,
	wants: ReadonlyMap<string, Want>,
	timeout: number,
): Promise<{ ok: boolean; path?: string; want?: Want; got?: Reply; last: Map<string, Reply | undefined> }> {
	const last = new Map<string, Reply | undefined>()
	const polled = await Promise.all(
		[...wants].map(async ([path, want]) => ({
			path,
			want,
			...(await pollUntil(ctx.client, path, (r) => shows(path, want, r), timeout)),
		})),
	)
	for (const p of polled) last.set(p.path, p.last)
	const failed = polled.find((p) => !p.ok)
	return failed ? { ok: false, path: failed.path, want: failed.want, got: failed.last, last } : { ok: true, last }
}

/** Sets each path the runner's way to another value of its kind, so the press after it has something to change. */
async function moveAway(ctx: AutoCtx, paths: readonly string[], now: Map<string, Reply | undefined>): Promise<boolean> {
	for (const path of paths) {
		const other = otherValue(path, now.get(path))
		if (!other) return false
		ctx.client.set(path, other)
	}
	const moved = await Promise.all(
		paths.map(async (path) =>
			pollUntil(ctx.client, path, (r) => r !== undefined && text(r) !== text(now.get(path)), 1000),
		),
	)
	for (const [i, path] of paths.entries()) now.set(path, moved[i].last)
	return moved.every((m) => m.ok)
}

const differs = (path: string, want: Want, reply: Reply | undefined): boolean =>
	want === -1 || !shows(path, want, reply)

function pick(dp: DirectPress, before: Map<string, Reply | undefined>): PressCandidate {
	const changesAll = (c: PressCandidate): boolean =>
		Object.entries(c.values).every(([p, v]) => differs(p, v, before.get(p)))
	return dp.candidates.find(changesAll) ?? dp.candidates[0]
}

function resultOf(ctx: AutoCtx, dp: DirectPress): Omit<CheckResult, 'outcome'> {
	return {
		id: dp.actionId,
		section: 'actions',
		protocol: ctx.protocol,
		key: dp.keys[0],
		keys: dp.keys,
		actionId: dp.actionId,
		path: dp.paths[0],
	}
}

const cellsOf = (ctx: AutoCtx, dp: DirectPress): string[] => [
	ctx.protocol === 'osc' ? 'OSC' : 'NAT',
	dp.actionId,
	where(dp),
]

async function runPress(ctx: AutoCtx, dp: DirectPress): Promise<Done> {
	const base = resultOf(ctx, dp)
	const cells = cellsOf(ctx, dp)
	const gap = emulatorGap(ctx, dp)
	const fail = (want: string, got: string | undefined, elapsed?: number): Done =>
		gap
			? {
					result: { ...base, outcome: 'info', want, got, note: `known Emulator gap: ${gap}` },
					line: { cells, tail: `known Emulator gap: ${gap}` },
				}
			: { result: { ...base, outcome: 'fail', want, got, ms: elapsed }, line: { cells, want, got } }

	for (const path of dp.paths) {
		if (await reachable(ctx, path)) continue
		const why = noPreamp(ctx, path)
		if (why && !gap)
			return { result: { ...base, outcome: 'skip', note: why }, line: { cells, tail: `skipped: ${why}` } }
		return fail(`an answer on ${path}`, 'none')
	}
	const unmet = await meetPreconditions(ctx, dp)
	if (unmet) return fail(`${unmet} set first`, describe(await getOnce(ctx.client, unmet)))
	const before = new Map<string, Reply | undefined>()
	for (const path of dp.paths) before.set(path, await getOnce(ctx.client, path))
	const from = ctx.module.sent.length
	const wants = new Map<string, Want>()
	const timeout = (dp.fade ? FADE_MS : 0) + 2000
	let elapsed: number
	let change: string

	if (dp.expect === 'recorded') {
		const chosen = pick(dp, before)
		const same = Object.entries(chosen.values)
			.filter(([p, v]) => !differs(p, v, before.get(p)))
			.map(([p]) => p)
		if (same.length > 0 && !(await moveAway(ctx, same, before)))
			return fail(`another value on ${same[0]} first`, describe(before.get(same[0])))
		for (const [p, v] of Object.entries(chosen.values)) wants.set(p, v === -1 ? flip(before.get(p)) : v)
		const started = performance.now()
		await press(ctx, dp.actionId, withFade(chosen.options))
		const back = await readBack(ctx, wants, timeout)
		elapsed = performance.now() - started
		if (!back.ok) return fail(short(back.want), afterSent(describe(back.got), ctx, back.path as string, from), elapsed)
		change = `${short(describe(before.get(dp.paths[0])))} → ${short(wants.get(dp.paths[0]))}`
		for (const [p, r] of back.last) before.set(p, r)
	} else if (dp.expect === 'sent') {
		const started = performance.now()
		await pressFromState(ctx, dp.actionId, withStep(dp, withFade(dp.candidates[0].options), before), before)
		await settled(ctx, dp.paths, from, dp.fade ? FADE_MS : 0)
		for (const path of dp.paths) {
			const sent = sentOn(ctx, path, from)
			if (sent.length === 0) return fail(`a set on ${path}`, 'nothing sent', performance.now() - started)
			const want = sent[sent.length - 1]
			if (!differs(path, want, before.get(path)))
				return fail(`a change from ${describe(before.get(path))}`, `sent ${short(want)}`)
			wants.set(path, want)
		}
		const back = await readBack(ctx, wants, timeout)
		elapsed = performance.now() - started
		if (!back.ok) return fail(short(back.want), afterSent(describe(back.got), ctx, back.path as string, from), elapsed)
		change = `${short(describe(before.get(dp.paths[0])))} → ${short(wants.get(dp.paths[0]))}`
		for (const [p, r] of back.last) before.set(p, r)
	} else {
		const partner = dp.partner as NonNullable<DirectPress['partner']>
		for (const path of dp.paths) {
			const want = wantOf(path, before.get(path))
			if (want === undefined) return fail(`a value on ${path}`, describe(before.get(path)))
			wants.set(path, want)
		}
		await pressFromState(ctx, partner.actionId, withStep(dp, withFade(partner.options), before), before)
		if (/store/.test(partner.actionId)) {
			if (!(await moveAway(ctx, dp.paths, before)))
				return fail(`another value on ${dp.paths[0]} after ${partner.actionId}`, describe(before.get(dp.paths[0])))
		} else {
			await settled(ctx, dp.paths, from, dp.fade ? FADE_MS : 0)
			const moved = await Promise.all(
				dp.paths.map(async (path) =>
					pollUntil(ctx.client, path, (r) => differs(path, wants.get(path) as Want, r), timeout),
				),
			)
			const stuck = moved.findIndex((m) => !m.ok)
			if (stuck >= 0) return fail(`a change by ${partner.actionId}`, describe(moved[stuck].last))
			for (const [i, path] of dp.paths.entries()) before.set(path, moved[i].last)
		}
		const started = performance.now()
		await pressFromState(
			ctx,
			dp.actionId,
			withFade(dp.candidates[0].options),
			/store/.test(partner.actionId) ? undefined : before,
		)
		const back = await readBack(ctx, wants, timeout)
		elapsed = performance.now() - started
		if (!back.ok) return fail(short(back.want), afterSent(describe(back.got), ctx, back.path as string, from), elapsed)
		change = `${partner.actionId}, back to ${short(wants.get(dp.paths[0]))}`
		for (const [p, r] of back.last) before.set(p, r)
	}

	if (dp.fade) await settled(ctx, dp.paths, from, 0)
	if (dp.toggle) {
		const flips = new Map(dp.paths.map((p) => [p, flip(before.get(p)) as Want]))
		await press(ctx, dp.actionId, dp.toggle)
		const back = await readBack(ctx, flips, 2000)
		if (!back.ok) return fail(`toggle to ${short(back.want)}`, describe(back.got))
		change += `, toggle → ${short(flips.get(dp.paths[0]))}`
	}
	const unsent = dp.paths.filter((p) => sentOn(ctx, p, from).length === 0)
	if (unsent.length > 0) return fail(`a set on ${unsent[0]}`, 'nothing sent')
	return {
		result: { ...base, outcome: 'pass', ms: elapsed, note: change },
		line: { cells: [...cells, change], tail: ms(elapsed) },
	}
}

function touches(dp: DirectPress): { leaves: Set<string>; swaps: string[] } {
	const leaves = new Set([
		...dp.paths.flatMap((p) => [p, ...(modelFor(p) ? [modelFor(p)!.leaf] : [])]),
		...preconditions(dp).map((c) => c.leaf),
		...dp.paths.flatMap((p) => Object.values(sourceLeaves(p) ?? {})),
	])
	const swaps = dp.paths.filter((p) => SWAP_LEAF.test(p)).map((p) => p.replace(/\/[^/]+$/, '/'))
	return { leaves, swaps }
}

/** Two presses may run at once when neither sets a leaf of the other, nor switches the node the other sets in. */
export function conflicts(a: DirectPress, b: DirectPress): boolean {
	const ta = touches(a)
	const tb = touches(b)
	if ([...ta.leaves].some((l) => tb.leaves.has(l))) return true
	const under = (swaps: string[], leaves: Set<string>): boolean =>
		swaps.some((s) => [...leaves].some((l) => l.startsWith(s)))
	return under(ta.swaps, tb.leaves) || under(tb.swaps, ta.leaves)
}

export function batches(presses: readonly DirectPress[]): DirectPress[][] {
	const queue = [...presses]
	const out: DirectPress[][] = []
	while (queue.length > 0) {
		const batch: DirectPress[] = []
		for (let i = 0; i < queue.length && batch.length < BATCH;) {
			const dp = queue[i]
			const fits = dp.alone ? batch.length === 0 : !batch.some((b) => b.alone || conflicts(b, dp))
			if (!fits) {
				i++
				continue
			}
			batch.push(dp)
			queue.splice(i, 1)
			if (dp.alone) break
		}
		out.push(batch)
	}
	return out
}

function refusal(ctx: AutoCtx, dp: DirectPress): Done | undefined {
	const base = resultOf(ctx, dp)
	const cells = cellsOf(ctx, dp)
	const quarantined = dp.paths.filter((p) => ctx.quarantined.has(p))
	if (quarantined.length > 0)
		return {
			result: { ...base, outcome: 'skip', note: 'quarantined' },
			line: { cells, tail: `skipped: ${quarantined[0]} quarantined` },
		}
	const nativeGap = ctx.emulator && ctx.protocol === 'native' ? nativeEmulatorGap(dp) : undefined
	if (nativeGap)
		return {
			result: { ...base, outcome: 'info', note: `known Emulator gap: ${nativeGap}` },
			line: { cells, tail: `known Emulator gap: ${nativeGap}` },
		}
	const refused = dp.paths.filter((p) => ctx.refuses(p))
	if (refused.length === 0) return undefined
	const gap = emulatorGap(ctx, dp)
	if (gap)
		return {
			result: { ...base, outcome: 'info', note: `known Emulator gap: ${gap}` },
			line: { cells, tail: `known Emulator gap: ${gap}` },
		}
	const note = `not pressed: the snapshot does not cover ${refused.slice(0, 2).join(', ')}${refused.length > 2 ? ` and ${refused.length - 2} more` : ''}`
	return { result: { ...base, outcome: 'skip', note }, line: { cells, tail: note } }
}

export const actionPresses: UnattendedCheck = {
	kind: 'unattended',
	name: 'actions',
	run: async (ctx) => {
		const results: CheckResult[] = []
		for (const batch of batches(ctx.plan.direct)) {
			const done = new Map<DirectPress, Done>()
			for (const dp of batch) {
				const refused = refusal(ctx, dp)
				if (refused) done.set(dp, refused)
			}
			const pressing = batch.filter((dp) => !done.has(dp))
			const blockedBefore = ctx.module.blocked.length
			ctx.allow([...new Set(pressing.flatMap((dp) => dp.paths))])
			try {
				const ran = await Promise.all(
					pressing.map(async (dp) =>
						runPress(ctx, dp).catch((error: unknown): Done => ({
							result: { ...resultOf(ctx, dp), outcome: 'fail', note: String(error) },
							line: {
								cells: cellsOf(ctx, dp),
								want: 'no error',
								got: error instanceof Error ? error.message : String(error),
							},
						})),
					),
				)
				for (const [i, dp] of pressing.entries()) done.set(dp, ran[i])
			} finally {
				ctx.allow([])
			}
			const blocked = [...new Set(ctx.module.blocked.slice(blockedBefore).map((b) => b.address))]
			for (const dp of batch) {
				let { result, line } = done.get(dp) as Done
				if (blocked.length > 0 && result.outcome === 'pass') {
					const got = `blocked ${blocked.join(', ')}`
					result = { ...result, outcome: 'fail', want: 'sets only on its own paths', got }
					line = { cells: line.cells.slice(0, 3), want: 'sets only on its own paths', got }
				}
				ctx.reporter.line({ outcome: result.outcome, ...line })
				results.push(result)
			}
		}
		return results
	},
}
