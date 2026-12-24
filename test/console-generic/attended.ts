import type { EventEmitter } from 'node:events'
import type { CompanionOptionValues, JsonValue } from '@companion-module/base'
import type { StartupState } from '../../emulator/src/index.ts'
import { press, type ConsoleModule } from '../console/console-module.ts'
import { text } from '../console/wing-client.ts'
import { sceneListOf } from '../../src/handlers/state-handler.ts'
import { NEEDS_ORDER, type Answer, type AttendedCheck, type CheckResult, type Needs, type PersonCtx } from './checks.ts'
import { getOnce, pollUntil, sleep } from './readback.ts'
import type { Reporter } from './reporter.ts'

const SANDBOX_CHOICE = /^(\/?ch[/:]40|ch40)$/

/** The feedback's defaults, with every dropdown that offers Ch 40 set to it. */
function onCh40(module: ConsoleModule, feedbackId: string): CompanionOptionValues {
	const definition = module.host.feedbackDefinitions[feedbackId]
	const options: CompanionOptionValues = {}
	if (!definition) return options
	for (const field of definition.options) {
		if (field.type !== 'dropdown' && field.type !== 'multidropdown') continue
		const choice = field.choices.find((c: { id: string | number }) => SANDBOX_CHOICE.test(String(c.id)))
		if (choice) options[field.id] = field.type === 'multidropdown' ? [choice.id] : choice.id
	}
	return options
}

const same = (a: JsonValue | undefined, b: JsonValue | undefined): boolean => JSON.stringify(a) === JSON.stringify(b)

function result(
	check: AttendedCheck,
	ctx: PersonCtx,
	outcome: CheckResult['outcome'],
	note?: string,
	ms?: number,
): CheckResult {
	ctx.reporter.line({
		outcome,
		cells: [check.name],
		tail: [note, ms !== undefined ? `${Math.round(ms)} ms` : ''].filter(Boolean).join('  '),
	})
	return { id: check.name, section: 'attended', protocol: ctx.protocol, outcome, note, ms }
}

/**
 * One line for the check, and one result per attended class of the action, so the record can fill the action's rows.
 */
function classResults(
	check: AttendedCheck,
	ctx: PersonCtx,
	actionId: string,
	outcome: CheckResult['outcome'],
	detail: { path: string; note?: string; want?: string; got?: string; ms?: number },
	scope: 'class' | 'row' = 'class',
): CheckResult[] {
	ctx.reporter.line({
		outcome,
		cells: [check.name],
		tail: [detail.note, detail.ms !== undefined ? `${Math.round(detail.ms)} ms` : ''].filter(Boolean).join('  '),
		want: outcome === 'fail' ? detail.want : undefined,
		got: outcome === 'fail' ? detail.got : undefined,
	})
	const classes = ctx.plan.classes.filter((c) => c.tier === 'attended' && c.actions.includes(actionId))
	return classes.map((c) => ({
		id: c.id,
		section: 'actions',
		protocol: ctx.protocol,
		key: c.key,
		...(scope === 'row' && { keys: [c.key] }),
		actionId,
		outcome,
		...detail,
	}))
}

const answered = (a: Answer): boolean => a === 'done'

const NOT_DONE: Record<Exclude<Answer, 'done'>, string> = {
	skip: 'skipped at the prompt',
	'skip-group': 'skipped with the rest of the group',
	timeout: 'no answer before the prompt timed out',
}

const notDone = (a: Answer): string => (a === 'done' ? '' : NOT_DONE[a])

const notConfirmed = (a: Answer): string => `not confirmed (${a === 'timeout' ? 'timed out' : 'skipped'})`

const clock = (ms: number): string => {
	const s = Math.floor(ms / 1000)
	return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

const PROGRESS_AFTER_MS = 3000
const PROGRESS_EVERY_MS = 10_000

/** Prints progress from 3 s on: the elapsed time and `seen`, every 10 s and whenever `seen` changes. */
export function waitShowing(reporter: Reporter, defaultTimeoutMs: number): PersonCtx['waitFor'] {
	return async (predicate, timeoutMs = defaultTimeoutMs, seen) => {
		const start = performance.now()
		let shown: { at: number; text: string } | undefined
		for (;;) {
			if (await predicate()) return true
			const elapsed = performance.now() - start
			if (elapsed >= timeoutMs) return false
			if (seen && elapsed >= PROGRESS_AFTER_MS) {
				const now = seen()
				if (!shown || now !== shown.text || elapsed - shown.at >= PROGRESS_EVERY_MS) {
					shown = { at: elapsed, text: now }
					reporter.line({
						outcome: 'info',
						cells: [`waiting ${clock(elapsed)} of ${clock(timeoutMs)} · ${now}`],
						sub: true,
					})
				}
			}
			await sleep(20)
		}
	}
}

const EMULATOR_LACKS: Partial<Record<Needs, string>> = {
	cable: 'the Emulator has no network cable to pull',
	media: 'the Emulator has no card or USB stick',
	gpio: 'the Emulator has no GPIO',
	'companion-ui': 'the Emulator has no Companion UI',
}

const shown = (value: JsonValue | undefined): string => (value === undefined ? 'no value' : JSON.stringify(value))

/** Does one change at the desk, then undoes it, and watches a feedback follow both. */
function watchFeedback(
	name: string,
	needs: Needs,
	setup: string,
	feedbackId: string,
	doIt: [todo: string, checks: string],
	undoIt: [todo: string, checks: string],
): AttendedCheck {
	const check: AttendedCheck = {
		kind: 'attended',
		name,
		needs,
		setup,
		run: async (ctx) => {
			if (ctx.emulator) return [result(check, ctx, 'skip', EMULATOR_LACKS[needs])]
			const definition = ctx.module.host.feedbackDefinitions[feedbackId]
			const label = definition ? definition.name : feedbackId
			const placed = ctx.module.host.placeFeedback(feedbackId, onCh40(ctx.module, feedbackId))
			try {
				await ctx.waitFor(() => placed.value !== undefined, 3000)
				const start = placed.value
				const seen = (): string => `${label} is ${shown(placed.value)}`
				const first = await ctx.prompt(doIt[0], `${doIt[1]} (now ${shown(start)})`)
				if (!answered(first)) return [result(check, ctx, 'skip', notDone(first))]
				const t0 = performance.now()
				if (!(await ctx.waitFor(() => !same(placed.value, start), 30_000, seen))) {
					return [result(check, ctx, 'fail', `${label} stayed ${shown(start)} for 30 s`)]
				}
				const changed = performance.now() - t0
				const changedTo = placed.value
				ctx.reporter.line({ outcome: 'pass', cells: [`${label}: ${shown(start)} → ${shown(changedTo)}`], sub: true })
				const second = await ctx.prompt(undoIt[0], `${undoIt[1]} (now ${shown(changedTo)})`)
				if (!answered(second)) return [result(check, ctx, 'fail', 'not undone at the desk: check the console')]
				const back = await ctx.waitFor(() => same(placed.value, start), 60_000, seen)
				const path = `${shown(start)} → ${shown(changedTo)} → ${shown(placed.value)}`
				return [
					result(
						check,
						ctx,
						back ? 'pass' : 'fail',
						back ? path : `${path}: ${label} did not come back to ${shown(start)} in 60 s`,
						changed,
					),
				]
			} finally {
				placed.remove()
			}
		},
	}
	return check
}

export const EMULATOR_SHOW: StartupState = {
	'/$ctl/lib/$scenes': 'Opening,Interval,Encore',
	'/cards/wlive/1/$stat/sdstate': 'READY',
	'/cards/wlive/1/$stat/sessions': 3,
	'/cards/wlive/1/$stat/markers': 2,
}

const LIB = '/$ctl/lib'
const SCENE_INDEX = '/$ctl/lib/$actidx'
const SCENE_SETS = ['/$ctl/lib/$actionidx', '/$ctl/lib/$action']
const RECALL_TIMEOUT_MS = 5000
// The Emulator answers in milliseconds, so a recall or delete it lacks shows long before the console's timeout.
const EMULATOR_GAP_MS = 1000
export const NO_SHOW = 'no show with two scenes open'
const NO_RECALL = 'known Emulator gap: the Emulator recalls no scene'

interface Show {
	scenes: string[]
	start: number
	other: number
}

async function readShow(ctx: PersonCtx): Promise<Show | undefined> {
	const list = await ctx.client.node(LIB, '?').catch(() => '')
	const scenes = sceneListOf({ address: LIB, args: [{ type: 's', value: list }] }) ?? []
	if (scenes.length < 2) return undefined
	const index = Number(text(await getOnce(ctx.client, SCENE_INDEX)) ?? 0)
	const start = index >= 1 && index <= scenes.length ? index : 1
	return { scenes, start, other: start === 2 ? 1 : 2 }
}

async function recall(
	ctx: PersonCtx,
	actionId: string,
	options: CompanionOptionValues,
	want: number,
): Promise<{ ok: boolean; ms: number; got?: string; sentIndex?: string }> {
	ctx.allow(SCENE_SETS)
	const sentBefore = ctx.module.sent.length
	const start = performance.now()
	try {
		await press(ctx.module, actionId, options)
		const set = ctx.module.sent.slice(sentBefore).find((m) => m.address === SCENE_SETS[0])
		const sentIndex = set?.args[0] === undefined ? undefined : String(set.args[0].value)
		const r = await pollUntil(
			ctx.client,
			SCENE_INDEX,
			(reply) => text(reply) === String(want),
			ctx.emulator ? EMULATOR_GAP_MS : RECALL_TIMEOUT_MS,
		)
		return { ok: r.ok, ms: performance.now() - start, got: text(r.last), sentIndex }
	} finally {
		ctx.allow([])
	}
}

const QUIET_MS = 500
const QUIET_CAP_MS = 5000

/**
 * Waits until no `/$ctl/lib` event has come in for 500 ms, at most 5 s: the console drops a GO that arrives while an
 * earlier recall still runs. Resolves with the time waited.
 */
async function libraryQuiet(ctx: PersonCtx): Promise<{ ms: number; quiet: boolean }> {
	const port = ctx.module.host.instance.session?.port as unknown as EventEmitter | undefined
	const start = performance.now()
	let last = start
	const heard = (message: { address: string }): void => {
		if (message.address.startsWith(LIB)) last = performance.now()
	}
	port?.on('message', heard)
	try {
		while (performance.now() - last < QUIET_MS) {
			if (performance.now() - start >= QUIET_CAP_MS) return { ms: performance.now() - start, quiet: false }
			await sleep(50)
		}
		return { ms: performance.now() - start, quiet: true }
	} finally {
		port?.off('message', heard)
	}
}

const VARIABLE_MS = 2000

function activeSceneNumber(ctx: PersonCtx): number | undefined {
	const number = ctx.module.host.variables.active_scene_number
	return typeof number === 'number' || typeof number === 'string' ? Number(number) : undefined
}

function sceneChecks(): AttendedCheck[] {
	let show: Show | undefined
	const setup = 'A show with at least two scenes open on the console'
	const open: AttendedCheck = {
		kind: 'attended',
		name: 'A show with two scenes is open',
		needs: 'scene',
		setup,
		run: async (ctx) => {
			const answer = await ctx.prompt(
				'Open a show with at least two scenes on the console and save it, then press Enter: the checks recall another scene and then this one, so unsaved changes are lost',
				"the console's scene list holds two scenes or more",
			)
			if (!answered(answer)) return [result(open, ctx, 'skip', notDone(answer))]
			show = await readShow(ctx)
			if (!show) return [result(open, ctx, 'skip', NO_SHOW)]
			return [result(open, ctx, 'pass', `${show.scenes.length} scenes, scene ${show.start} active`)]
		},
	}
	const byNumber: AttendedCheck = {
		kind: 'attended',
		name: 'Recall Scene by Number',
		needs: 'scene',
		setup,
		run: async (ctx) => {
			if (!show) return [result(byNumber, ctx, 'skip', NO_SHOW)]
			const placed = ctx.module.host.placeFeedback('active-scene', { scene: show.scenes[show.other - 1] })
			try {
				const r = await recall(ctx, 'recall-scene-by-number', { sceneId: show.other }, show.other)
				if (!r.ok && ctx.emulator) return [result(byNumber, ctx, 'info', NO_RECALL)]
				const feedback = r.ok && (await ctx.waitFor(() => placed.value === true, 2000))
				const other = show.other
				const variable = r.ok && (await ctx.waitFor(() => activeSceneNumber(ctx) === other, VARIABLE_MS))
				const outcome = r.ok && feedback ? 'pass' : 'fail'
				const moved = r.ok ? `scene ${show.start} → ${show.other}` : `the console stayed at scene ${r.got ?? '?'}`
				return [
					...classResults(byNumber, ctx, 'recall-scene-by-number', outcome, {
						path: SCENE_SETS[0],
						note: `${moved}; Active Scene ${feedback ? '✓' : '✗'}; active_scene_number ${variable ? '✓' : `✗ (${activeSceneNumber(ctx) ?? 'empty'})`}`,
						want: `scene ${show.other} active`,
						got: r.got,
						ms: r.ms,
					}),
					...ctx.plan.feedbackClasses
						.filter((c) => c.feedbacks.includes('active-scene'))
						.map((c): CheckResult => ({
							id: c.id,
							section: 'feedbacks',
							protocol: ctx.protocol,
							key: c.key,
							feedbackId: 'active-scene',
							path: SCENE_INDEX,
							outcome: feedback ? 'pass' : 'fail',
						})),
				]
			} finally {
				placed.remove()
			}
		},
	}
	const byName: AttendedCheck = {
		kind: 'attended',
		name: 'Recall Scene by Name, back to the active scene',
		needs: 'scene',
		setup,
		run: async (ctx) => {
			if (!show) return [result(byName, ctx, 'skip', NO_SHOW)]
			const name = show.scenes[show.start - 1]
			const times = show.scenes.filter((s) => s === name).length
			if (times > 1)
				return [result(byName, ctx, 'fail', `the show holds "${name}" ${times} times; a recall by name needs one`)]
			const map = (): Map<string, number> | undefined => ctx.module.host.instance.stateHandler?.state?.sceneNameToIdMap
			const known = await ctx.waitFor(() => map()?.has(name) ?? false, 3000)
			if (!known) return [result(byName, ctx, 'fail', `the module has no scene "${name}" in its list`)]
			const settled = await libraryQuiet(ctx)
			const r = await recall(ctx, 'recall-scene-by-name', { sceneName: name }, show.start)
			if (!r.ok && ctx.emulator) return [result(byName, ctx, 'info', NO_RECALL)]
			const wait = `${settled.quiet ? 'quiet' : 'not quiet'} after ${Math.round(settled.ms)} ms`
			// A by-name recall proves the module's name lookup, which only this action has, so it speaks for its own row.
			return classResults(
				byName,
				ctx,
				'recall-scene-by-name',
				r.ok ? 'pass' : 'fail',
				{
					path: SCENE_SETS[0],
					note: `"${name}" → scene ${show.start}; the module maps it to ${map()?.get(name) ?? '?'} and sent $actionidx ${r.sentIndex ?? 'nothing'}; ${wait}`,
					want: `scene ${show.start} active`,
					got: r.got,
					ms: r.ms,
				},
				'row',
			)
		},
	}
	return [open, byNumber, byName]
}

const SAVE_PATH = '/$ctl/cfg/$savenow'

function saveCheck(): AttendedCheck {
	const check: AttendedCheck = {
		kind: 'attended',
		name: 'Save',
		needs: 'save',
		setup: 'Consent to write the console data to its internal flash',
		run: async (ctx) => {
			const answer = await ctx.prompt(
				'Type y and press Enter to save the console data to its internal flash with the Save action; each save wears the flash a little',
				`the Save action sends ${SAVE_PATH}, and the console still answers after it`,
				'y',
			)
			if (!answered(answer)) return [result(check, ctx, 'skip', notConfirmed(answer))]
			const sentBefore = ctx.module.sent.length
			ctx.allow([SAVE_PATH])
			try {
				await press(ctx.module, 'save-now', {})
				await ctx.waitFor(() => ctx.module.sent.length > sentBefore, 1000)
			} finally {
				ctx.allow([])
			}
			const sent = ctx.module.sent.slice(sentBefore).find((m) => m.address === SAVE_PATH)
			const answering = (await getOnce(ctx.client, SCENE_INDEX, 2000)) !== undefined
			const ok = sent !== undefined && !sent.blocked && answering
			if (ok && ctx.emulator)
				return [result(check, ctx, 'info', 'known Emulator gap: the Emulator has no flash; the set went out')]
			return classResults(check, ctx, 'save-now', ok ? 'pass' : 'fail', {
				path: SAVE_PATH,
				note: ok ? 'sent; the console confirms nothing, and answers after it' : undefined,
				want: 'one set, and the console still answering',
				...(!ok && { got: !sent ? 'nothing sent' : sent.blocked ? 'blocked' : 'no answer after the save' }),
			})
		},
	}
	return check
}

const card = (path: string): string => `/cards/wlive/1/$stat/${path}`

interface DeleteTarget {
	what: string
	typed: string
	options: CompanionOptionValues
	/** What the card shows now, such as `2 markers`; polled after the press until it reads `want`. */
	read: (ctx: PersonCtx) => Promise<string>
	want: string
}

const DELETE_MS = 60_000
const CARD_POLL_MS = 250

function deleteCheck(
	name: string,
	actionId: string,
	path: string,
	target: (ctx: PersonCtx) => Promise<DeleteTarget | string>,
): AttendedCheck {
	const check: AttendedCheck = {
		kind: 'attended',
		name,
		needs: 'delete',
		setup: 'An SD card in slot 1 whose sessions and markers may be deleted',
		run: async (ctx) => {
			const state = text(await getOnce(ctx.client, card('sdstate')))
			if (state !== 'READY') return [result(check, ctx, 'skip', `no SD card ready in slot 1 (${state ?? 'no answer'})`)]
			const found = await target(ctx)
			if (typeof found === 'string') return [result(check, ctx, 'skip', found)]
			const before = await found.read(ctx)
			const answer = await ctx.prompt(
				`Type ${found.typed} and press Enter to ${found.what}`,
				`SD card 1 shows ${found.want} (now ${before})`,
				{ typed: found.typed },
			)
			if (!answered(answer)) return [result(check, ctx, 'skip', notConfirmed(answer))]
			ctx.allow([path])
			const start = performance.now()
			try {
				await press(ctx.module, actionId, found.options)
			} finally {
				ctx.allow([])
			}
			let seen = before
			let readAt = 0
			const ok = await ctx.waitFor(
				async () => {
					if (performance.now() - readAt >= CARD_POLL_MS) {
						seen = await found.read(ctx)
						readAt = performance.now()
					}
					return seen === found.want
				},
				ctx.emulator ? EMULATOR_GAP_MS : DELETE_MS,
				() => `SD card 1 shows ${seen}`,
			)
			if (!ok && ctx.emulator)
				return [result(check, ctx, 'info', 'known Emulator gap: the Emulator has no SD card; the set went out')]
			return classResults(check, ctx, actionId, ok ? 'pass' : 'fail', {
				path,
				note: `${found.what}: ${before} → ${seen}`,
				want: found.want,
				got: seen,
				ms: performance.now() - start,
			})
		},
	}
	return check
}

const counted = (n: number, what: string): string => `${n} ${what}${n === 1 ? '' : 's'}`

const count = async (ctx: PersonCtx, leaf: string): Promise<number> =>
	Number(text(await getOnce(ctx.client, card(leaf))) ?? Number.NaN)

export function deleteChecks(): AttendedCheck[] {
	return [
		deleteCheck('Delete Marker', 'delete-marker', '/cards/wlive/1/$ctl/deletemarker', async (ctx) => {
			const markers = await count(ctx, 'markers')
			if (!(markers >= 1)) return 'no marker in the open session on SD card 1'
			return {
				what: `delete marker ${markers} of the open session on SD card 1`,
				typed: `DELETE MARKER ${markers} SD1`,
				options: { card: '1', marker: markers },
				read: async (c) => counted(await count(c, 'markers'), 'marker'),
				want: counted(markers - 1, 'marker'),
			}
		}),
		deleteCheck('Delete Session', 'delete-session', '/cards/wlive/1/$ctl/deletesession', async (ctx) => {
			const sessions = await count(ctx, 'sessions')
			if (!(sessions >= 1)) return 'no session on SD card 1'
			return {
				what: `delete session ${sessions} on SD card 1`,
				typed: `DELETE SESSION ${sessions} SD1`,
				options: { card: '1', session: sessions },
				read: async (c) => counted(await count(c, 'sessions'), 'session'),
				want: counted(sessions - 1, 'session'),
			}
		}),
		deleteCheck('Format Card', 'format-card', '/cards/wlive/1/$ctl/formatsdcard', async () => ({
			what: 'format SD card 1, which deletes everything on it',
			typed: 'FORMAT SD1',
			options: { card: '1' },
			read: async (c) =>
				`${text(await getOnce(c.client, card('sdstate'))) ?? 'no state'}, ${counted(await count(c, 'sessions'), 'session')}`,
			want: 'READY, 0 sessions',
		})),
	]
}

export function attendedChecks(): AttendedCheck[] {
	return [
		watchFeedback(
			'Connection State follows the cable',
			'cable',
			'The console reachable over its network cable',
			'connection-state',
			['Pull the network cable out of the console, then press Enter', 'the Connection State feedback changes'],
			['Plug the network cable back into the console, then press Enter', 'the Connection State feedback comes back'],
		),
		...sceneChecks(),
		saveCheck(),
		...deleteChecks(),
	]
}

/**
 * Works through the groups in `NEEDS_ORDER`, so the deletes come last; `g` at a plain prompt skips the rest of the
 * group. A typed confirmation has no such answer: each delete asks on its own.
 */
export async function runAttended(ctx: PersonCtx, checks: readonly AttendedCheck[]): Promise<CheckResult[]> {
	const results: CheckResult[] = []
	for (const needs of NEEDS_ORDER) {
		const group = checks.filter((c) => c.needs === needs)
		if (group.length === 0) continue
		ctx.reporter.section(`Attended · ${needs}: ${group[0].setup}`, group.length)
		let skipped = false
		const groupCtx: PersonCtx = {
			...ctx,
			prompt: async (todo, checks, confirm) => {
				const answer = await ctx.prompt(todo, checks, confirm)
				if (answer === 'skip-group' && confirm === undefined) skipped = true
				return answer
			},
		}
		for (const check of group) {
			if (skipped) {
				results.push(result(check, ctx, 'skip', 'group skipped'))
				continue
			}
			results.push(...(await check.run(groupCtx)))
		}
	}
	return results
}
