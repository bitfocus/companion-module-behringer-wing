import type { CompanionOptionValues } from '@companion-module/base'
import { isSandboxed } from '../console/sandbox.ts'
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
import type { Inventory, Press, RecordedSet } from './record.ts'

export type Tier = 'unattended' | 'consent' | 'attended'

/** Sandbox leaves no unattended check may set, with the reason a person has to decide. */
export const HELD_BACK: readonly { pattern: RegExp; reason: string }[] = [
	{
		pattern: /^\/dca\/16(\/|$)/,
		reason: 'DCA 16 is "ALL DCA" with 39 members on the test console; it stays read-only until it is isolated',
	},
	{ pattern: /^\/ch\/40\/in\/set\/\$/, reason: 'the preamp of Ch 40 is shared with AES50 A 45' },
]

export function heldBack(path: string): string | undefined {
	return HELD_BACK.find((h) => h.pattern.test(path))?.reason
}

// A Sandbox strip's send to another bus or matrix changes that bus's or matrix's mix.
const FOREIGN_SEND = /\/send\/(?!(16|MX8)(\/|$))[^/]+/

export function mayRunnerSet(path: string): boolean {
	return isSandboxed(path) && heldBack(path) === undefined && !FOREIGN_SEND.test(path)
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
	tier: Tier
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

export interface Plan {
	classes: ClassProof[]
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
	'set-light-intensities': 'sets through a scene of light levels the mock does not hold',
	'fx-tap-tempo': 'needs two presses in time; module-logic case',
	'read-osc-value': 'only reads; module-logic case',
	'send-osc': 'user path and arguments; module-logic case "Send OSC"',
	'copy-source-names': 'reads node data first; not checked on the console yet',
	'copy-strip-settings': 'reads node data first; module-logic case "Copy the EQ of Ch 39 to Ch 40"',
	'copy-selected-strip-settings': 'reads node data and the selected strip; not checked on the console yet',
	'paste-strip-settings-to-selected': 'reads node data and the selected strip; not checked on the console yet',
}

const MODULE_ONLY_FEEDBACK = 'reads no console path: module state, meters or the connection'

function classOf(set: RecordedSet): { key: string; kind: Kind; shape: Shape; twin: boolean } {
	const kind = kindOf(set.path)
	const shape = shapeOf(set.value, set.path)
	const twin = isTwin(set.path)
	return { key: classKey(kind, shape, twin), kind, shape, twin }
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
	const d = definitionOf(path)
	const min = d?.min ?? 0
	const max = d?.max ?? 1
	switch (kind) {
		case 'fader':
			return [-20, -6]
		case 'linear':
		case 'log':
			return [min + (max - min) / 4, min + ((max - min) * 3) / 4].map((v) => Math.round(v * 10) / 10)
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

/** A leaf a person may let the attended session set: held back for a reason they can weigh, never DCA 16. */
export function mayConsentTo(path: string): boolean {
	return isSandboxed(path) && !HELD_BACK[0].pattern.test(path) && !FOREIGN_SEND.test(path)
}

/** Presses that set only this one path, all inside what the runner may set, grouped by action and path. */

function candidates(presses: readonly Press[], key: string, settable = mayRunnerSet): Candidate[] {
	const groups = new Map<string, Candidate>()
	for (const press of presses) {
		if (press.sets.length === 0) continue
		const paths = [...new Set(press.sets.map((s) => s.path))]
		if (paths.length !== 1 || !paths.every(settable)) continue
		const last = press.sets[press.sets.length - 1]
		if (classOf(last).key !== key) continue
		const id = `${press.actionId} ${paths[0]}`
		const group = groups.get(id) ?? { actionId: press.actionId, path: paths[0], presses: [] }
		group.presses.push(press)
		groups.set(id, group)
	}
	// Ch 40 first: it is the strip the doc and the person at the desk know as the Sandbox.
	return [...groups.values()].sort(
		(a, b) =>
			Number(!a.path.startsWith('/ch/40/')) - Number(!b.path.startsWith('/ch/40/')) || a.path.length - b.path.length,
	)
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
				const d = definitionOf(candidate.path)
				const end = kind === 'fader' ? -144 : d?.max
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

export function buildPlan(inventory: Inventory): Plan {
	const hasFade = new Map(inventory.actions.map((a) => [a.id, a.hasFade]))
	const names = new Map(inventory.actions.map((a) => [a.id, a.name]))

	const classes = new Map<string, ClassProof>()
	const actionClasses = new Map<string, Set<string>>()
	const rows = new Map<string, Row>()
	const addClass = (key: string, kind: Kind, shape: Shape, twin: boolean, actionId: string, path: string): void => {
		const proof = classes.get(key) ?? {
			id: '',
			key,
			kind,
			shape,
			twin,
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
			addClass(c.key, c.kind, c.shape, c.twin, press.actionId, set.path)
			if (hasFade.get(press.actionId) && FLOAT_KINDS.includes(c.kind) && c.shape === 'number') {
				addClass(classKey(c.kind, 'fade', c.twin), c.kind, 'fade', c.twin, press.actionId, set.path)
			}
		}
	}

	for (const proof of classes.values()) {
		const lookup = proof.shape === 'fade' ? classKey(proof.kind, 'number', proof.twin) : proof.key
		const pool = proof.shape === 'fade' ? inventory.presses.filter((p) => hasFade.get(p.actionId)) : inventory.presses
		for (const candidate of candidates(pool, lookup)) {
			const steps = stepsFor(candidate, proof.kind, proof.shape, hasFade.get(candidate.actionId) ?? false)
			if (!steps) continue
			if (!proof.path) Object.assign(proof, { path: candidate.path, actionId: candidate.actionId, steps })
			else if (proof.alternatives.length < MAX_ALTERNATIVES && candidate.path !== proof.path) {
				proof.alternatives.push({ path: candidate.path, actionId: candidate.actionId, steps })
			}
		}
		if (proof.kind === 'unknown') {
			proof.tier = 'attended'
			proof.reason = `not in the schema: ${proof.templates.slice(0, 2).join(', ')}`
			proof.path = undefined
			proof.steps = []
		} else if (!proof.path) {
			const held = inventory.presses
				.flatMap((p) => p.sets)
				.find((s) => classOf(s).key === lookup && isSandboxed(s.path) && heldBack(s.path))
			proof.tier = held ? 'consent' : 'attended'
			proof.reason = held
				? `${held.path}: ${heldBack(held.path)}`
				: `no Sandbox path in the class (${proof.templates.slice(0, 2).join(', ')})`
			for (const candidate of held ? candidates(pool, lookup, mayConsentTo) : []) {
				const steps = stepsFor(candidate, proof.kind, proof.shape, hasFade.get(candidate.actionId) ?? false)
				if (!steps) continue
				Object.assign(proof, { path: candidate.path, actionId: candidate.actionId, steps })
				break
			}
		}
	}
	const sortedClasses = sortClasses([...classes.values()])
	sortedClasses.forEach((c, i) => (c.id = `A${i + 1}`))

	const feedbackClasses = new Map<string, FeedbackProof>()
	const feedbackHasClass = new Set<string>()
	const feedbackRows = new Map<string, Row>()
	const feedbackNames = new Map(inventory.feedbacks.map((f) => [f.id, f.name]))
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
			if (!d?.readOnly && kind !== 'unknown' && mayRunnerSet(path) && read.paths.length <= 2) {
				if (!proof.path) Object.assign(proof, { path, feedbackId: read.feedbackId, options: read.options })
				else if (
					proof.alternatives.length < MAX_ALTERNATIVES &&
					path !== proof.path &&
					!proof.alternatives.some((a) => a.path === path)
				) {
					proof.alternatives.push({ path, feedbackId: read.feedbackId, options: read.options })
				}
			}
			feedbackClasses.set(key, proof)
		}
	}
	for (const proof of feedbackClasses.values()) {
		if (proof.path || proof.tier === 'observe') {
			if (proof.tier === 'observe') proof.reason = 'read-only on the console: a Get is the only check'
			continue
		}
		const held = inventory.feedbackReads
			.flatMap((r) => r.paths)
			.find((p) => feedbackKeyOf(p) === proof.key && isSandboxed(p) && heldBack(p))
		proof.tier = proof.kind === 'unknown' ? 'attended' : held ? 'consent' : 'attended'
		proof.reason =
			proof.kind === 'unknown'
				? `not in the schema: ${proof.templates.slice(0, 2).join(', ')}`
				: held
					? `${held}: ${heldBack(held)}`
					: `no Sandbox path in the class (${proof.templates.slice(0, 2).join(', ')})`
	}
	const sortedFeedbackClasses = sortClasses([...feedbackClasses.values()])
	sortedFeedbackClasses.forEach((c, i) => (c.id = `F${i + 1}`))

	const actionExemptions: Exemption[] = []
	const uncoveredActions: string[] = []
	for (const action of inventory.actions) {
		if (actionClasses.has(action.id)) continue
		const reason =
			SENDS_NOTHING_ALONE[action.id] ??
			(/(^|[-_])store([-_]|$)/.test(action.id) ? 'only stores in the module; rides on its restore' : undefined)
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

function feedbackKeyOf(path: string): string {
	const d = definitionOf(path)
	return `${kindOf(path)}${isTwin(path) ? ' $' : ''}${d?.readOnly ? ' ro' : ''}`
}

/** The class manifest: what a reviewer sees change when an action or the schema moves. */
export function manifest(plan: Plan): string {
	const lines: string[] = []
	for (const c of plan.classes) {
		const where =
			c.tier === 'unattended'
				? `${c.path} via ${c.actionId}`
				: `${c.tier}: ${c.reason}${c.path ? ` (attended run: ${c.path} via ${c.actionId})` : ''}`
		lines.push(
			`${c.id.padEnd(4)} ${c.key.padEnd(20)} ${String(c.actions.length).padStart(3)} actions ${String(c.templates.length).padStart(4)} templates  ${where}`,
		)
	}
	for (const c of plan.feedbackClasses) {
		const where = c.path ? `${c.path} via ${c.feedbackId}` : `${c.tier}: ${c.reason}`
		lines.push(
			`${c.id.padEnd(4)} ${c.key.padEnd(20)} ${String(c.feedbacks.length).padStart(3)} feedbacks ${String(c.templates.length).padStart(4)} templates  ${where}`,
		)
	}
	for (const e of plan.actionExemptions) lines.push(`exempt action ${e.id}: ${e.reason}`)
	for (const e of plan.feedbackExemptions) lines.push(`exempt feedback ${e.id}: ${e.reason}`)
	return lines.join('\n') + '\n'
}

export interface Coverage {
	kind: 'actions' | 'feedbacks'
	total: number
	/** In at least one class with an unattended proof. */
	proved: string[]
	/** Only in classes that need consent or a person. */
	notProved: string[]
	exempt: string[]
}

export function coverage(plan: Plan): Coverage[] {
	const ofKind = (
		kind: Coverage['kind'],
		classes: readonly { tier: string; members: string[] }[],
		exemptions: readonly Exemption[],
	): Coverage => {
		const all = new Set(classes.flatMap((c) => c.members))
		const proved = new Set(classes.filter((c) => c.tier === 'unattended').flatMap((c) => c.members))
		return {
			kind,
			total: all.size + exemptions.length,
			proved: [...proved].sort(),
			notProved: [...all].filter((id) => !proved.has(id)).sort(),
			exempt: exemptions.map((e) => e.id).sort(),
		}
	}
	return [
		ofKind(
			'actions',
			plan.classes.map((c) => ({ tier: c.tier, members: c.actions })),
			plan.actionExemptions,
		),
		ofKind(
			'feedbacks',
			plan.feedbackClasses.map((c) => ({ tier: c.tier, members: c.feedbacks })),
			plan.feedbackExemptions,
		),
	]
}
