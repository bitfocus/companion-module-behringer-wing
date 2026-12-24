import type { CompanionOptionValues } from '@companion-module/base'
import type { Needs } from './checks.ts'
import {
	classKey,
	definitionOf,
	familyOf,
	FLOAT_KINDS,
	isTwin,
	kindOf,
	shapeOf,
	templateOf,
	type Kind,
	type Shape,
} from './classify.ts'
import { effectOf, type Effect } from './effects.ts'
import { gridOf } from './preamp.ts'
import { partnerOf, type Inventory, type Press, type RecordedSet } from './record.ts'

export type Tier = 'unattended' | 'attended'

/** The attended groups that have checks; a class that needs another one stays not covered. */
export const ATTENDED_BUILT: readonly Needs[] = ['scene', 'save', 'delete']

/** Feedbacks in a Get-only class that an attended check watches change: Active Scene follows a scene recall. */
const ATTENDED_FEEDBACKS: readonly string[] = ['active-scene']

const EFFECT_REASON: Record<Exclude<Effect, 'set'>, string> = {
	scene: 'recalls a scene; needs a show with two scenes open',
	save: 'saves on the console; needs an explicit y',
	delete: 'deletes on the console; needs its target typed in full',
	media: 'needs a card or a USB stick in the console',
	gpio: 'switches a GPIO: needs something wired to it',
}

export interface Step {
	options: CompanionOptionValues
	/** What the console must read back: a value of the path's kind, or `flip` for a toggle press. */
	expect: number | string | 'flip'
}

export interface ClassProof {
	id: string
	key: string
	kind: Kind
	shape: Shape
	twin: boolean
	effect: Effect
	tier: Tier
	/** The attended group whose checks prove the class. */
	needs?: Needs
	reason?: string
	path?: string
	actionId?: string
	steps: Step[]
	/** Other representatives, tried in order when the path does not answer, as a path that depends on a model. */
	alternatives: { path: string; actionId: string; steps: Step[] }[]
	/** Actions whose recorded sets fall in the class. */
	actions: string[]
	templates: string[]
}

export interface FeedbackProof {
	id: string
	key: string
	kind: Kind
	twin: boolean
	tier: Tier | 'observe'
	needs?: Needs
	reason?: string
	path?: string
	feedbackId?: string
	options?: CompanionOptionValues
	alternatives: { path: string; feedbackId: string; options: CompanionOptionValues }[]
	feedbacks: string[]
	templates: string[]
}

export interface Exemption {
	id: string
	reason: string
}

/** A doc row: one action on one strip family in one class. */
export interface Row {
	key: string
	actionId: string
	actionName: string
	family: string
	classes: string[]
	paths: string[]
}

/** A set of options to press, with the last value the mock desk got on each path. */
export interface PressCandidate {
	options: CompanionOptionValues
	values: Record<string, number | string>
}

/**
 * One action pressed on its own. `recorded`: the console must show the candidate's values, a toggle (-1) the other
 * value. `sent`: an adjust, whose result depends on the value before; the console must show what the module sent.
 * `before`: a restore or an undo; the partner is pressed first, and the console must show the value from before it.
 */
export interface DirectPress {
	actionId: string
	expect: 'recorded' | 'sent' | 'before'
	partner?: { actionId: string; options: CompanionOptionValues }
	/** The number option that sets the step of an adjust: the action's own for `sent`, the partner's for an undo. */
	step?: string
	paths: string[]
	/** The classes the press proves for the action's row; with a fade, also the fade class. */
	keys: string[]
	fade: boolean
	/** It reads or sets the selected strip, or sets many paths, so no other press runs beside it. */
	alone: boolean
	/** Tried in order: the run takes the first whose values differ from what the console shows. */
	candidates: PressCandidate[]
	/** A toggle press on the same paths, pressed after the candidate. */
	toggle?: CompanionOptionValues
}

export interface Plan {
	classes: ClassProof[]
	/** Every action with a plain recorded press, pressed once by the run. */
	direct: DirectPress[]
	feedbackClasses: FeedbackProof[]
	actionExemptions: Exemption[]
	feedbackExemptions: Exemption[]
	/** Every concrete path an action sets or a feedback reads, for the read-only sweep. */
	sweep: string[]
	rows: Row[]
	/** The same for feedbacks: `actionId` holds the feedback id. */
	feedbackRows: Row[]
	/** Action ids with neither a class nor an exemption: a gap that `yarn test` fails on. */
	uncoveredActions: string[]
	uncoveredFeedbacks: string[]
}

const MAX_ALTERNATIVES = 5

const KIND_ORDER: readonly Kind[] = [
	'fader',
	'linear',
	'log',
	'int01',
	'int-min1',
	'int',
	'enum',
	'floatEnum',
	'string',
	'unknown',
]
const SHAPE_ORDER: readonly Shape[] = ['number', 'fade', 'toggle', 'text', 'swap']

// Actions that send nothing alone; the module-logic cases or a person cover them.
const SENDS_NOTHING_ALONE: Record<string, string> = {
	'fx-tap-tempo': 'needs presses in time; module-logic case "Tap tempo on FX 4"',
	'read-osc-value': 'only reads into a module variable; nothing changes on the console',
	'send-osc': 'user path and arguments; module-logic case "Send OSC"',
	'copy-source-names': 'reads node data first; module-logic case "Copy a source name and colour"',
	'copy-strip-settings': 'reads node data first; module-logic case "Copy the EQ of Ch 39 to Ch 40"',
	'copy-selected-strip-settings':
		'reads node data and the selected strip; module-logic case "Copy and paste the selected EQ"',
	'paste-strip-settings-to-selected':
		'reads node data and the selected strip; module-logic case "Copy and paste the selected EQ"',
}

const MODULE_ONLY_FEEDBACK = 'reads no console path: module state, meters or the connection'

function keyOf(kind: Kind, shape: Shape, twin: boolean, effect: Effect): string {
	return `${classKey(kind, shape, twin)}${effect === 'set' ? '' : ` ${effect}`}`
}

function classOf(set: RecordedSet): { key: string; kind: Kind; shape: Shape; twin: boolean; effect: Effect } {
	const kind = kindOf(set.path)
	const shape = shapeOf(set.value, set.path)
	const twin = isTwin(set.path)
	const effect = effectOf(set.path)
	return { key: keyOf(kind, shape, twin, effect), kind, shape, twin, effect }
}

// Equal candidates go to the strips the person at the desk knows from the old suite, and sends to Bus 16 and Mtx 8.
const PREFERRED = ['/ch/40/', '/bus/16/', '/mtx/8/', '/fx/4/', '/$ctl/$stat/selidx']
const OWN_SEND = /\/send\/(16|MX8)(\/|$)/

export function preference(path: string): number[] {
	return [
		Number(!path.startsWith('/ch/40/')),
		Number(/\/send\//.test(path) && !OWN_SEND.test(path)),
		Number(!PREFERRED.some((p) => path.startsWith(p))),
		Number(path.startsWith('/dca/')),
		path.length,
	]
}

function byPreference(a: string, b: string): number {
	const pa = preference(a)
	const pb = preference(b)
	for (let i = 0; i < pa.length; i++) if (pa[i] !== pb[i]) return pa[i] - pb[i]
	return a.localeCompare(b)
}

function sortClasses<T extends { kind: Kind; shape?: Shape; twin: boolean; key: string }>(list: T[]): T[] {
	return list.sort(
		(a, b) =>
			KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) ||
			SHAPE_ORDER.indexOf(a.shape ?? 'number') - SHAPE_ORDER.indexOf(b.shape ?? 'number') ||
			Number(a.twin) - Number(b.twin) ||
			a.key.localeCompare(b.key),
	)
}

/** Values to set on a number option that the action sends as is, per kind of the path. */
export function pickNumbers(kind: Kind, path: string): number[] {
	const d = gridOf(path)
	const min = d?.min ?? 0
	const max = d?.max ?? 1
	const step = kind === 'linear' && d?.steps && d.steps > 1 ? (max - min) / (d.steps - 1) : undefined
	const onGrid = (v: number): number => (step ? min + Math.round((v - min) / step) * step : v)
	switch (kind) {
		case 'fader':
			return [-20, -6]
		case 'linear':
		case 'log':
			return [min + (max - min) / 4, min + ((max - min) * 3) / 4].map((v) => Math.round(onGrid(v) * 10) / 10)
		case 'int01':
			return [0, 1]
		case 'int-min1':
		case 'int':
			return [min + 1, min + 2].map((v) => Math.min(v, max))
		default:
			return []
	}
}

interface Candidate {
	actionId: string
	path: string
	presses: Press[]
}

/**
 * Presses that set only this one path, grouped by action and path. An action that sets anything but a plain set with
 * any of its options is never a candidate, so no unattended proof presses an action that can save, delete or recall.
 */
function candidates(presses: readonly Press[], key: string, plainActions: ReadonlySet<string>): Candidate[] {
	const groups = new Map<string, Candidate>()
	for (const press of presses) {
		if (press.sets.length === 0 || !plainActions.has(press.actionId)) continue
		const paths = [...new Set(press.sets.map((s) => s.path))]
		if (paths.length !== 1 || effectOf(paths[0]) !== 'set') continue
		const last = press.sets[press.sets.length - 1]
		if (classOf(last).key !== key) continue
		const id = `${press.actionId} ${paths[0]}`
		const group = groups.get(id) ?? { actionId: press.actionId, path: paths[0], presses: [] }
		group.presses.push(press)
		groups.set(id, group)
	}
	return [...groups.values()].sort((a, b) => byPreference(a.path, b.path))
}

export function plainActions(inventory: Inventory): Set<string> {
	const unplain = new Set(
		inventory.presses.filter((p) => p.sets.some((s) => effectOf(s.path) !== 'set')).map((p) => p.actionId),
	)
	return new Set(inventory.actions.map((a) => a.id).filter((id) => !unplain.has(id)))
}

function stepsFor(candidate: Candidate, kind: Kind, shape: Shape, hasFade: boolean): Step[] | undefined {
	const valueOf = (p: Press): number | string => p.sets[p.sets.length - 1].value
	if (shape === 'toggle') {
		const press = candidate.presses.find((p) => valueOf(p) === -1)
		return press
			? [
					{ options: press.options, expect: 'flip' },
					{ options: press.options, expect: 'flip' },
				]
			: undefined
	}
	// A number option the action sends unchanged lets the plan choose the value from the kind.
	if (shape === 'number' || shape === 'fade') {
		const identity = candidate.presses.find(
			(p) => p.varied && typeof p.options[p.varied] === 'number' && p.options[p.varied] === valueOf(p),
		)
		const picks = pickNumbers(kind, candidate.path)
		if (identity?.varied && picks.length > 1) {
			const option = identity.varied
			const fade = shape === 'fade' && hasFade ? { fadeDuration: 1000 } : {}
			const steps = picks.map((v) => ({ options: { ...identity.options, [option]: v, ...fade }, expect: v }))
			if (shape === 'number' && FLOAT_KINDS.includes(kind)) {
				const end = kind === 'fader' ? -144 : gridOf(candidate.path)?.max
				if (end !== undefined) steps.push({ options: { ...identity.options, [option]: end }, expect: end })
			}
			return steps
		}
		if (shape === 'fade') return undefined
	}
	if (kind === 'string') {
		const identity = candidate.presses.find((p) => p.varied && p.options[p.varied] === valueOf(p))
		const max = definitionOf(candidate.path)?.maxLength
		if (identity?.varied && max !== undefined) {
			const option = identity.varied
			// The second text is longer than the leaf takes, so the console's truncation shows.
			return ['Gtest', 'G'.repeat(max + 4)].map((v) => ({ options: { ...identity.options, [option]: v }, expect: v }))
		}
	}
	const distinct = new Map<string, Press>()
	for (const p of candidate.presses) {
		const v = valueOf(p)
		if (typeof v === 'number' && Math.abs(v) > 1e6) continue
		if (!distinct.has(String(v))) distinct.set(String(v), p)
	}
	const chosen = [...distinct.values()].slice(0, 3).slice(-2)
	if (chosen.length < 2) return undefined
	return chosen.map((p) => ({ options: p.options, expect: valueOf(p) }))
}

const MAX_CANDIDATES = 4
const ADJUST = /(^|[-_])(delta|adjust)([-_]|$)/
// A press that sets this many paths runs alone, so a batch never waits on it.
const ALONE_PATHS = 8

function lastValues(press: Press): Record<string, number | string> {
	const values: Record<string, number | string> = {}
	for (const set of press.sets) values[set.path] = set.value
	return values
}

const isToggle = (c: PressCandidate): boolean => Object.values(c.values).some((v) => v === -1)

function distinct(presses: readonly Press[]): PressCandidate[] {
	const seen = new Map<string, PressCandidate>()
	for (const p of presses) {
		const values = lastValues(p)
		if (Object.values(values).some((v) => typeof v === 'number' && Math.abs(v) > 1e6)) continue
		const signature = JSON.stringify(values)
		if (!seen.has(signature)) seen.set(signature, { options: p.options, values })
	}
	return [...seen.values()]
}

// An adjust by the smallest step that is not zero moves the value without running into the end of its range.
function bySmallStep(presses: readonly Press[]): Press[] {
	const step = (p: Press): number => {
		const v = p.varied ? p.options[p.varied] : undefined
		return typeof v === 'number' && v !== 0 ? Math.abs(v) : Number.POSITIVE_INFINITY
	}
	return presses.filter((p) => Number.isFinite(step(p))).sort((a, b) => step(a) - step(b))
}

function groupRank(paths: readonly string[]): number[] {
	const best = [...paths].sort(byPreference)[0]
	return [Number(paths.some((p) => kindOf(p) === 'unknown')), ...preference(best).slice(0, -1), paths.length]
}

function compareRanks(a: number[], b: number[]): number {
	for (let i = 0; i < Math.min(a.length, b.length); i++) if (a[i] !== b[i]) return a[i] - b[i]
	return a.length - b.length
}

export function directPresses(inventory: Inventory, plain: ReadonlySet<string>): DirectPress[] {
	const ids = inventory.actions.map((a) => a.id)
	const optionIds = new Map(inventory.actions.map((a) => [a.id, a.optionIds]))
	const hasFade = new Map(inventory.actions.map((a) => [a.id, a.hasFade]))
	const groupsOf = (actionId: string): Map<string, Press[]> => {
		const groups = new Map<string, Press[]>()
		for (const p of inventory.presses) {
			if (p.actionId !== actionId || p.sets.length === 0) continue
			if (p.sets.some((s) => effectOf(s.path) !== 'set')) continue
			const key = [...new Set(p.sets.map((s) => s.path))].sort().join(' ')
			groups.set(key, [...(groups.get(key) ?? []), p])
		}
		return groups
	}
	const out: DirectPress[] = []
	for (const action of inventory.actions) {
		if (!plain.has(action.id)) continue
		const groups = [...groupsOf(action.id)].sort((a, b) =>
			compareRanks(groupRank(a[0].split(' ')), groupRank(b[0].split(' '))),
		)
		if (groups.length === 0) continue
		const partnerId = partnerOf(action.id, ids)
		const expect: DirectPress['expect'] = partnerId ? 'before' : ADJUST.test(action.id) ? 'sent' : 'recorded'
		const [pathKey, presses] = groups[0]
		const paths = pathKey.split(' ')
		const all = distinct(expect === 'sent' ? [...bySmallStep(presses), ...presses] : presses)
		const plainValues = all.filter((c) => !isToggle(c))
		const candidates = (plainValues.length > 0 ? plainValues : all).slice(0, MAX_CANDIDATES)
		const toggle = plainValues.length > 0 ? all.find(isToggle)?.options : undefined
		const fade = hasFade.get(action.id) ?? false
		let partner: DirectPress['partner']
		let step = expect === 'sent' ? bySmallStep(presses)[0]?.varied : undefined
		if (partnerId && /store/.test(partnerId)) {
			const own = new Set(optionIds.get(partnerId) ?? [])
			const options = Object.fromEntries(Object.entries(candidates[0].options).filter(([id]) => own.has(id)))
			partner = { actionId: partnerId, options }
		} else if (partnerId) {
			const adjusts = groupsOf(partnerId).get(pathKey) ?? []
			const adjust = bySmallStep(adjusts)[0] ?? adjusts[0]
			if (!adjust) continue
			partner = { actionId: partnerId, options: adjust.options }
			step = bySmallStep(adjusts)[0]?.varied
		}
		const keys = new Set<string>()
		for (const c of [...candidates.slice(0, 1), ...all.filter((c) => toggle && c.options === toggle)]) {
			for (const [path, value] of Object.entries(c.values)) {
				const cls = classOf({ path, value, float: false })
				keys.add(cls.key)
				if (fade && FLOAT_KINDS.includes(cls.kind) && cls.shape === 'number') {
					keys.add(keyOf(cls.kind, 'fade', cls.twin, cls.effect))
				}
			}
		}
		const options = [...candidates.map((c) => c.options), ...(toggle ? [toggle] : [])]
		const alone =
			paths.length > ALONE_PATHS ||
			paths.some((p) => p.startsWith('/$ctl/$stat/')) ||
			options.some((o) => Object.values(o).includes('current'))
		out.push({ actionId: action.id, expect, partner, step, paths, keys: [...keys], fade, alone, candidates, toggle })
	}
	return out
}

export function buildPlan(inventory: Inventory): Plan {
	const hasFade = new Map(inventory.actions.map((a) => [a.id, a.hasFade]))
	const names = new Map(inventory.actions.map((a) => [a.id, a.name]))

	const classes = new Map<string, ClassProof>()
	const actionClasses = new Map<string, Set<string>>()
	const rows = new Map<string, Row>()
	const plain = plainActions(inventory)
	const addClass = (
		key: string,
		kind: Kind,
		shape: Shape,
		twin: boolean,
		effect: Effect,
		actionId: string,
		path: string,
	): void => {
		const proof = classes.get(key) ?? {
			id: '',
			key,
			kind,
			shape,
			twin,
			effect,
			tier: 'unattended' as Tier,
			steps: [],
			alternatives: [],
			actions: [],
			templates: [],
		}
		if (!proof.actions.includes(actionId)) proof.actions.push(actionId)
		const template = templateOf(path)
		if (!proof.templates.includes(template)) proof.templates.push(template)
		classes.set(key, proof)
		const set = actionClasses.get(actionId) ?? new Set()
		set.add(key)
		actionClasses.set(actionId, set)
		const rowKey = `${actionId}/${familyOf(path)}`
		const row = rows.get(rowKey) ?? {
			key: rowKey,
			actionId,
			actionName: names.get(actionId) ?? actionId,
			family: familyOf(path),
			classes: [],
			paths: [],
		}
		if (!row.classes.includes(key)) row.classes.push(key)
		if (!row.paths.includes(path)) row.paths.push(path)
		rows.set(rowKey, row)
	}

	for (const press of inventory.presses) {
		for (const set of press.sets) {
			const c = classOf(set)
			addClass(c.key, c.kind, c.shape, c.twin, c.effect, press.actionId, set.path)
			if (hasFade.get(press.actionId) && FLOAT_KINDS.includes(c.kind) && c.shape === 'number') {
				const fade = keyOf(c.kind, 'fade', c.twin, c.effect)
				addClass(fade, c.kind, 'fade', c.twin, c.effect, press.actionId, set.path)
			}
		}
	}

	for (const proof of classes.values()) {
		const lookup = proof.shape === 'fade' ? keyOf(proof.kind, 'number', proof.twin, proof.effect) : proof.key
		const pool = proof.shape === 'fade' ? inventory.presses.filter((p) => hasFade.get(p.actionId)) : inventory.presses
		for (const candidate of proof.effect === 'set' ? candidates(pool, lookup, plain) : []) {
			const steps = stepsFor(candidate, proof.kind, proof.shape, hasFade.get(candidate.actionId) ?? false)
			if (!steps) continue
			if (!proof.path) Object.assign(proof, { path: candidate.path, actionId: candidate.actionId, steps })
			else if (proof.alternatives.length < MAX_ALTERNATIVES && candidate.path !== proof.path) {
				proof.alternatives.push({ path: candidate.path, actionId: candidate.actionId, steps })
			}
		}
		if (proof.effect !== 'set') {
			proof.tier = 'attended'
			proof.needs = proof.effect
			proof.reason = EFFECT_REASON[proof.effect]
		} else if (proof.kind === 'unknown') {
			proof.tier = 'attended'
			proof.reason = `not in the schema: ${proof.templates.slice(0, 2).join(', ')}`
			proof.path = undefined
			proof.steps = []
			proof.alternatives = []
		} else if (!proof.path) {
			proof.tier = 'attended'
			proof.reason = `no press that sets only its own path (${proof.templates.slice(0, 2).join(', ')})`
		}
	}
	const sortedClasses = sortClasses([...classes.values()])
	sortedClasses.forEach((c, i) => (c.id = `A${i + 1}`))

	const feedbackClasses = new Map<string, FeedbackProof>()
	const feedbackHasClass = new Set<string>()
	const feedbackRows = new Map<string, Row>()
	const feedbackNames = new Map(inventory.feedbacks.map((f) => [f.id, f.name]))
	const feedbackCandidates = new Map<string, { path: string; feedbackId: string; options: CompanionOptionValues }[]>()
	for (const read of inventory.feedbackReads) {
		for (const path of read.paths) {
			const kind = kindOf(path)
			const d = definitionOf(path)
			const twin = isTwin(path)
			const key = `${kind}${twin ? ' $' : ''}${d?.readOnly ? ' ro' : ''}`
			const proof = feedbackClasses.get(key) ?? {
				id: '',
				key,
				kind,
				twin,
				tier: (d?.readOnly ? 'observe' : 'unattended') as FeedbackProof['tier'],
				alternatives: [],
				feedbacks: [],
				templates: [],
			}
			if (!proof.feedbacks.includes(read.feedbackId)) proof.feedbacks.push(read.feedbackId)
			const template = templateOf(path)
			if (!proof.templates.includes(template)) proof.templates.push(template)
			feedbackHasClass.add(read.feedbackId)
			const rowKey = `${read.feedbackId}/${familyOf(path)}`
			const row = feedbackRows.get(rowKey) ?? {
				key: rowKey,
				actionId: read.feedbackId,
				actionName: feedbackNames.get(read.feedbackId) ?? read.feedbackId,
				family: familyOf(path),
				classes: [],
				paths: [],
			}
			if (!row.classes.includes(key)) row.classes.push(key)
			if (!row.paths.includes(path)) row.paths.push(path)
			feedbackRows.set(rowKey, row)
			if (!d?.readOnly && kind !== 'unknown' && effectOf(path) === 'set' && read.paths.length <= 2) {
				const list = feedbackCandidates.get(key) ?? []
				if (!list.some((c) => c.path === path)) list.push({ path, feedbackId: read.feedbackId, options: read.options })
				feedbackCandidates.set(key, list)
			}
			feedbackClasses.set(key, proof)
		}
	}
	for (const proof of feedbackClasses.values()) {
		if (proof.tier === 'observe') {
			proof.reason = 'read-only on the console: a Get is the only check'
			continue
		}
		const [first, ...rest] = (feedbackCandidates.get(proof.key) ?? []).sort((a, b) => byPreference(a.path, b.path))
		if (first) {
			Object.assign(proof, first)
			proof.alternatives = rest.slice(0, MAX_ALTERNATIVES)
			continue
		}
		proof.tier = 'attended'
		proof.reason =
			proof.kind === 'unknown'
				? `not in the schema: ${proof.templates.slice(0, 2).join(', ')}`
				: `no path a set changes alone (${proof.templates.slice(0, 2).join(', ')})`
	}
	const sortedFeedbackClasses = sortClasses([...feedbackClasses.values()])
	sortedFeedbackClasses.forEach((c, i) => (c.id = `F${i + 1}`))

	const actionExemptions: Exemption[] = []
	const uncoveredActions: string[] = []
	for (const action of inventory.actions) {
		if (actionClasses.has(action.id)) continue
		const reason =
			SENDS_NOTHING_ALONE[action.id] ??
			(/(^|[-_])store([-_]|$)/.test(action.id)
				? 'stores in the module, not on the console; its restore partner covers it'
				: undefined)
		if (reason) actionExemptions.push({ id: action.id, reason })
		else uncoveredActions.push(action.id)
	}
	const feedbackExemptions: Exemption[] = []
	for (const feedback of inventory.feedbacks) {
		if (!feedbackHasClass.has(feedback.id)) feedbackExemptions.push({ id: feedback.id, reason: MODULE_ONLY_FEEDBACK })
	}

	const sweep = new Set<string>()
	for (const press of inventory.presses) for (const s of press.sets) sweep.add(s.path)
	for (const read of inventory.feedbackReads) for (const p of read.paths) sweep.add(p)

	return {
		classes: sortedClasses,
		direct: directPresses(inventory, plain),
		feedbackClasses: sortedFeedbackClasses,
		actionExemptions,
		feedbackExemptions,
		sweep: [...sweep].sort(),
		rows: [...rows.values()],
		feedbackRows: [...feedbackRows.values()],
		uncoveredActions,
		uncoveredFeedbacks: [],
	}
}

/** The class manifest: what a reviewer sees change when an action or the schema moves. */
export function manifest(plan: Plan): string {
	const lines: string[] = []
	const attended = (c: { tier: string; needs?: Needs; reason?: string }): string =>
		`${c.tier}${c.needs ? ` (${c.needs})` : ''}: ${c.reason}`
	for (const c of plan.classes) {
		const where = c.tier === 'unattended' ? `${c.path} via ${c.actionId}` : attended(c)
		lines.push(
			`${c.id.padEnd(4)} ${c.key.padEnd(24)} ${String(c.actions.length).padStart(3)} actions ${String(c.templates.length).padStart(4)} templates  ${where}`,
		)
	}
	for (const c of plan.feedbackClasses) {
		const where = c.path ? `${c.path} via ${c.feedbackId}` : attended(c)
		lines.push(
			`${c.id.padEnd(4)} ${c.key.padEnd(24)} ${String(c.feedbacks.length).padStart(3)} feedbacks ${String(c.templates.length).padStart(4)} templates  ${where}`,
		)
	}
	for (const d of plan.direct) {
		const more = d.paths.length > 1 ? ` +${d.paths.length - 1}` : ''
		const flags = [d.fade && 'fade', d.toggle && 'toggle', d.alone && 'alone'].filter(Boolean).join(' ')
		const partner = d.partner ? ` after ${d.partner.actionId}` : ''
		lines.push(
			`press ${d.actionId.padEnd(34)} ${d.expect.padEnd(8)} ${d.paths[0]}${more}${partner}${flags ? `  (${flags})` : ''}`,
		)
	}
	for (const e of plan.actionExemptions) lines.push(`exempt action ${e.id}: ${e.reason}`)
	for (const e of plan.feedbackExemptions) lines.push(`exempt feedback ${e.id}: ${e.reason}`)
	return lines.join('\n') + '\n'
}

export interface Coverage {
	kind: 'actions' | 'feedbacks'
	total: number
	/**
	 * Actions: pressed on their own by the run, by a module-logic case, or as the store before its restore.
	 * Feedbacks: in at least one class with an unattended proof.
	 */
	unattended: string[]
	/** Actions in an unattended class that the run never presses on their own: a gap. */
	byClass: string[]
	/** Otherwise in a class that an attended check proves. */
	attended: string[]
	/** Only in classes that need a person for whom no check is built yet, or not in the schema. */
	notCovered: string[]
	exempt: string[]
}

export function coverage(plan: Plan, logicActions: readonly string[] = []): Coverage[] {
	const ofKind = (
		kind: Coverage['kind'],
		classes: readonly { tier: string; needs?: Needs; members: string[]; person?: boolean }[],
		exemptions: readonly Exemption[],
		pressed: ReadonlySet<string> | undefined,
		watched: readonly string[] = [],
	): Coverage => {
		const all = new Set([...classes.flatMap((c) => c.members), ...exemptions.map((e) => e.id)])
		const inUnattended = new Set(classes.filter((c) => c.tier === 'unattended').flatMap((c) => c.members))
		const unattended = pressed ? new Set([...pressed].filter((id) => all.has(id))) : inUnattended
		const person = new Set(classes.filter((c) => c.person).flatMap((c) => c.members))
		const byClass = pressed ? [...inUnattended].filter((id) => !pressed.has(id) && !person.has(id)) : []
		const attended = new Set(
			classes
				.filter((c) => c.needs && ATTENDED_BUILT.includes(c.needs))
				.flatMap((c) => c.members)
				.concat(watched.filter((id) => all.has(id)))
				.filter((id) => !unattended.has(id) && (pressed ? true : !inUnattended.has(id))),
		)
		const exempt = exemptions.map((e) => e.id).filter((id) => !unattended.has(id))
		const placed = new Set([...unattended, ...byClass, ...attended, ...exempt])
		return {
			kind,
			total: all.size,
			unattended: [...unattended].sort(),
			byClass: byClass.sort(),
			attended: [...attended].sort(),
			notCovered: [...all].filter((id) => !placed.has(id)).sort(),
			exempt: exempt.sort(),
		}
	}
	const pressed = new Set([
		...plan.direct.flatMap((d) => [
			d.actionId,
			...(d.partner && /store/.test(d.partner.actionId) ? [d.partner.actionId] : []),
		]),
		...logicActions,
	])
	return [
		ofKind(
			'actions',
			plan.classes.map((c) => ({ tier: c.tier, needs: c.needs, members: c.actions, person: c.effect !== 'set' })),
			plan.actionExemptions,
			pressed,
		),
		ofKind(
			'feedbacks',
			plan.feedbackClasses.map((c) => ({ tier: c.tier, members: c.feedbacks })),
			plan.feedbackExemptions,
			undefined,
			ATTENDED_FEEDBACKS,
		),
	]
}
