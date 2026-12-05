import type { CompanionOptionValues, JsonValue } from '@companion-module/base'
import { parseStrip, sendSelPath } from '../../src/paths/index.ts'
import type { Category, Definition, Definitions, OptionDefinition } from './definitions.ts'
import { derivedIntent, emptyIntent, mergeIntent, type Intent, type IntentContext } from './intent.ts'
import { overrideOf } from './overrides.ts'
import type { Sandbox } from './sandbox.ts'

export type Options = CompanionOptionValues

export interface CaseStep {
	actionId: string
	name: string
	options: Options
	/** Pressed on the Emulator instead when `options` would set what is already there, so the case still changes something. */
	alternative?: Options
	/** An Adjust's delta: its sign is chosen at run time so the value moves away from the nearer end of its range. */
	delta?: { option: string; magnitude: number }
	/** Presses the action's Toggle choice. */
	toggle?: boolean
}

export interface LiveCase {
	id: string
	category: Category
	/** Why the case is never pressed: it destroys what the snapshot cannot restore. */
	destructive?: string
	steps: CaseStep[]
	/** Checked after the last step and reported on its own; it never decides pass or fail. */
	feedback?: { feedbackId: string; options: Options }
	/** Listed but never pressed. */
	skip?: string
	/** Sets a known value, then toggles twice: the first Toggle must change it, the second bring it back. */
	toggle?: boolean
	intent?: Intent
	notes: string[]
}

export const FADE_MS = 300

const SELECTOR_IDS = new Set(['sel', 'channel', 'src', 'dest', 'insert', 'tb', 'fx', 'mon', 'card', 'gpio', 'group'])
const FADE_IDS = new Set(['fadeDuration', 'fadeAlgorithm', 'fadeType'])
const PICKERS = new Set(['dropdown', 'multidropdown'])

/** Adjust, then Undo, which must bring the value back. The last field is the Adjust's delta option. */
const ADJUST_FAMILIES: [string, string, string][] = [
	['fader-delta', 'undo-fader-delta', 'delta'],
	['panorama-delta', 'undo-panorama', 'pan'],
	['delta-send-fader', 'undo-send-fader', 'delta'],
	['delta-send-panorama', 'undo-send-panorama', 'delta'],
	['adjust-osc-value', 'undo-osc-adjust', 'delta'],
	['matrix_direct_in_delta_fader', 'matrix_direct_in_undo_delta_fader', 'delta'],
	['delta-gain', 'undo-delta-gain', 'gain'],
]

/** Store sends nothing, so it is checked through a change and a Restore that must bring the stored value back. */
const STORE_FAMILIES: [string, string, string][] = [
	['store-fader', 'set-fader', 'restore-fader'],
	['store-panorama', 'set-panorama', 'restore-panorama'],
	['store-send-fader', 'set-send-fader', 'restore-send-fader'],
	['store-send-panorama', 'set-send-panorama', 'restore-send-panorama'],
	['store-osc-value', 'set-osc-value', 'restore-osc-value'],
	['matrix_direct_in_store_fader', 'matrix_direct_in_set_fader', 'matrix_direct_in_recall_fader'],
	['store-gain', 'set-gain', 'restore-gain'],
]

/** Adjusts with no Undo; the delta option is the one the action's parameter dropdown shows. */
const LONE_ADJUSTS: Record<string, (options: Options) => string> = {
	'delta-eq-band': (options) => (typeof options.parameter === 'string' ? options.parameter : 'gain'),
}

const SANDBOX_KEYS: Record<string, keyof Sandbox> = {
	mon: 'monitor',
	tb: 'talkback',
	card: 'card',
	fx: 'fx',
	gpio: 'gpio',
}

function pickSelector(option: OptionDefinition, sandbox: Sandbox, notes: string[]): JsonValue | undefined {
	const ids = (option.choices ?? []).map((choice) => String(choice.id))
	const strip = sandbox.strips.find((s) => ids.includes(s))
	if (strip) return strip
	const key = SANDBOX_KEYS[option.id]
	const value = key ? sandbox[key] : undefined
	if (typeof value === 'string' && ids.includes(value)) return value
	notes.push(`'${option.id}' has no Sandbox choice; kept the default ${JSON.stringify(option.default)}`)
	return option.default as JsonValue | undefined
}

/** Away from the default, inside the range, on the step. */
function pickNumber(option: OptionDefinition): number {
	const min = option.min ?? -100
	const max = option.max ?? 100
	const fallback = typeof option.default === 'number' ? option.default : 0
	let value = fallback + (max - fallback) * 0.37
	if (value === fallback) value = min + (max - min) * 0.37
	const step = option.step ?? 1
	return Number((Math.round(value / step) * step).toFixed(6))
}

// Exact label: GPIO modes such as "Toggle Normally Open" are definite values.
const isToggle = (choice: { label: string }): boolean => /^toggle$/i.test(choice.label.trim())

/** Definite choices only: a Toggle would make the expected value depend on what was there before. */
function definiteChoices(option: OptionDefinition): (string | number)[] {
	return (option.choices ?? []).filter((choice) => !isToggle(choice)).map((choice) => choice.id)
}

function toggleOf(definition: Definition): { option: string; value: string | number } | undefined {
	for (const option of definition.options) {
		const choice = option.type === 'dropdown' ? option.choices?.find(isToggle) : undefined
		if (choice) return { option: option.id, value: choice.id }
	}
	return undefined
}

/** A step-sized tenth of the option's maximum, so an Adjust moves clearly but stays well inside the range. */
function deltaMagnitude(option: OptionDefinition | undefined): number {
	const step = option?.step ?? 1
	return Number(Math.max(step, Math.round(((option?.max ?? 10) * 0.1) / step) * step).toFixed(6))
}

interface Target {
	/** Empty for the first target, so the ids of the Sandbox's first strip stay as they were. */
	suffix: string
	options: Options
	skip?: string
}

const kindOf = (path: string): string => path.split('/')[1] ?? path

/** Every Sandbox strip the action's selector offers, or every source and destination pair the WING has a send for. */
function targetsOf(definition: Definition, sandbox: Sandbox): Target[] {
	const offered = (id: string, types = PICKERS): string[] => {
		const option = definition.options.find((o) => o.id === id && types.has(o.type))
		const ids = (option?.choices ?? []).map((choice) => String(choice.id))
		return sandbox.strips.filter((strip) => ids.includes(strip))
	}
	const sources = offered('src')
	const destinations = offered('dest', new Set(['dropdown']))
	if (sources.length > 0 && destinations.length > 0) {
		const pairs = new Map<string, [string, string]>()
		for (const src of sources) {
			for (const dest of destinations) {
				if (sendSelPath(src, dest, 'on') === undefined) continue
				const kinds = `${kindOf(src)}:${kindOf(dest)}`
				const known = pairs.get(kinds)
				if (!known || (known[0] === known[1] && src !== dest)) pairs.set(kinds, [src, dest])
			}
		}
		return [...pairs].map(([kinds, [src, dest]], index) => ({
			suffix: index === 0 ? '' : `@${kinds}`,
			options: { src, dest },
			...(src === dest && { skip: `a ${kindOf(src)} cannot send to itself; needs a second Sandbox ${kindOf(src)}` }),
		}))
	}
	for (const id of ['sel', 'channel', 'dest']) {
		const strips = offered(id).filter(
			(strip, index, all) => all.findIndex((s) => kindOf(s) === kindOf(strip)) === index,
		)
		if (strips.length > 0) {
			return strips.map((strip, index) => ({
				suffix: index === 0 ? '' : `@${kindOf(strip)}`,
				options: { [id]: strip },
			}))
		}
	}
	return [{ suffix: '', options: {} }]
}

function twoSources(definition: Definition, base: LiveCase, sandbox: Sandbox): string[] | undefined {
	const option = definition.options.find((o) => o.id === 'src' && o.type === 'multidropdown')
	const dest = base.steps[0]?.options.dest
	if (!option || typeof dest !== 'string') return undefined
	const offered = new Set((option.choices ?? []).map((choice) => String(choice.id)))
	const sources = sandbox.strips.filter(
		(strip, index, all) =>
			offered.has(strip) &&
			strip !== dest &&
			sendSelPath(strip, dest, 'on') !== undefined &&
			all.findIndex((s) => kindOf(s) === kindOf(strip)) === index,
	)
	return sources.length >= 2 ? sources.slice(0, 2) : undefined
}

function generateStep(
	actionId: string,
	definition: Definition,
	sandbox: Sandbox,
	fadeMs: number,
	notes: string[],
	target: Options,
): CaseStep {
	const options: Options = {}
	let alternative: Options | undefined
	for (const option of definition.options) {
		if (option.type === 'static-text') continue
		if (FADE_IDS.has(option.id)) {
			if (option.id === 'fadeDuration') options[option.id] = fadeMs
			continue
		}
		if (SELECTOR_IDS.has(option.id) && PICKERS.has(option.type)) {
			const picked = pickSelector(option, sandbox, notes)
			options[option.id] = option.type === 'multidropdown' ? [picked ?? null] : picked
			continue
		}
		switch (option.type) {
			case 'number':
				options[option.id] = pickNumber(option)
				break
			case 'dropdown': {
				const definite = definiteChoices(option)
				const first =
					definite.find((id) => String(id) !== String(option.default)) ?? definite[0] ?? (option.default as JsonValue)
				options[option.id] = first
				const second = definite.find((id) => String(id) !== String(first))
				if (alternative === undefined && second !== undefined) alternative = { [option.id]: second }
				break
			}
			case 'textinput':
				options[option.id] = 'LiveRun'
				break
			case 'checkbox':
				options[option.id] = !option.default
				break
		}
	}
	for (const [id, value] of Object.entries(target)) {
		if (id in options) options[id] = Array.isArray(options[id]) && !Array.isArray(value) ? [value ?? null] : value
	}
	const override = overrideOf(actionId).options?.(sandbox)
	if (override) Object.assign(options, override)
	return {
		actionId,
		name: definition.name,
		options,
		...(alternative && { alternative: { ...options, ...alternative } }),
	}
}

function matchFeedback(
	definition: Definition,
	step: CaseStep,
	feedbacks: Record<string, Definition>,
): LiveCase['feedback'] {
	const ids = definition.options.map((o) => o.id)
	const selectors = ids.filter((id) => SELECTOR_IDS.has(id))
	const values = ids.filter((id) => !SELECTOR_IDS.has(id) && !FADE_IDS.has(id) && id in step.options)
	for (const [feedbackId, feedback] of Object.entries(feedbacks)) {
		if (feedback.type !== 'boolean') continue
		const feedbackIds = feedback.options.map((o) => o.id)
		if (!selectors.every((id) => feedbackIds.includes(id))) continue
		if (!values.some((id) => feedbackIds.includes(id))) continue
		const options: Options = {}
		for (const option of feedback.options) {
			const { id } = option
			const value = step.options[id]
			if (id in step.options) {
				options[id] = Array.isArray(value) && option.type !== 'multidropdown' ? (value[0] ?? null) : value
			}
			if (id === 'comparison') options[id] = 'eq'
		}
		return { feedbackId, options }
	}
	return undefined
}

/**
 * Every action the module defines, as Live Cases: families folded into one case each, one case per Sandbox strip kind
 * or send the action takes, and, on the first of them, one fade case per fading Set and one Toggle case.
 */
export function planCases(definitions: Definitions, sandbox: Sandbox): LiveCase[] {
	const { actions, feedbacks, categories } = definitions
	const partners = new Set([
		...ADJUST_FAMILIES.map(([, undo]) => undo),
		...STORE_FAMILIES.map(([, , restore]) => restore),
	])
	const cases: LiveCase[] = []

	const makeCase = (id: string, actionIds: string[], fadeMs: number, target: Target): LiveCase | undefined => {
		if (!actionIds.every((a) => actions[a])) return undefined
		const notes: string[] = []
		const steps = actionIds.map((a) => generateStep(a, actions[a], sandbox, fadeMs, notes, target.options))
		const primary = actionIds[0]
		const { destructive } = overrideOf(primary)
		const skip = [...actionIds.map((a) => overrideOf(a).skip), target.skip].find((s) => s !== undefined)
		return {
			id,
			category: categories[primary] ?? 'common',
			...(destructive && { destructive }),
			steps,
			...(skip && { skip }),
			notes,
		}
	}

	for (const actionId of Object.keys(actions)) {
		if (partners.has(actionId)) continue
		const definition = actions[actionId]
		const adjust = ADJUST_FAMILIES.find(([a]) => a === actionId)
		const store = STORE_FAMILIES.find(([s]) => s === actionId)
		const actionIds = adjust ? [adjust[0], adjust[1]] : store ? [...store] : [actionId]
		const single = !adjust && !store
		const targets = targetsOf(definition, sandbox)
		const variants: LiveCase[] = []
		for (const target of targets) {
			const planned = makeCase(`${actionId}${target.suffix}`, actionIds, 0, target)
			if (!planned) continue
			const first = planned.steps[0]
			const deltaOption = adjust?.[2] ?? LONE_ADJUSTS[actionId]?.(first.options)
			if (deltaOption) {
				const magnitude = deltaMagnitude(definition.options.find((o) => o.id === deltaOption))
				first.delta = { option: deltaOption, magnitude }
				first.options[deltaOption] = magnitude
				if (first.alternative) first.alternative[deltaOption] = magnitude
			}
			if (single) {
				const feedback = matchFeedback(definition, first, feedbacks)
				if (feedback) planned.feedback = feedback
			}
			variants.push(planned)
		}
		const [base, ...others] = variants
		if (!base) continue
		cases.push(base)
		if (single && definition.options.some((o) => o.id === 'fadeDuration')) {
			const fade = makeCase(`${actionId}#fade`, [actionId], FADE_MS, targets[0])
			if (fade) cases.push(fade)
		}
		const toggle = single ? toggleOf(definition) : undefined
		if (toggle) {
			const [first] = base.steps
			const known: CaseStep = { actionId, name: first.name, options: first.options }
			const pressed: CaseStep = { ...known, options: { ...known.options, [toggle.option]: toggle.value }, toggle: true }
			cases.push({
				id: `${actionId}#toggle`,
				category: base.category,
				...(base.destructive && { destructive: base.destructive }),
				steps: [known, pressed, pressed],
				...(base.skip && { skip: base.skip }),
				toggle: true,
				notes: base.notes,
			})
		}
		const sources = single ? twoSources(definition, base, sandbox) : undefined
		if (sources) {
			const [first] = base.steps
			cases.push({
				...base,
				id: `${actionId}#sources`,
				steps: [{ ...first, options: { ...first.options, src: sources } }],
			})
		}
		cases.push(...others)
	}
	declareIntents(cases, { sandbox, strips: stripsOf(definitions) })
	return cases
}

function stripsOf(definitions: Definitions): string[] {
	const strips = new Set<string>()
	for (const definition of Object.values(definitions.actions)) {
		for (const option of definition.options) {
			for (const choice of option.choices ?? []) if (parseStrip(String(choice.id))) strips.add(String(choice.id))
		}
	}
	return [...strips]
}

/** Throws for an action that would run without a declared intent, rather than trust what the Emulator saw. */
function declareIntents(cases: LiveCase[], context: IntentContext): void {
	const missing = new Set<string>()
	for (const each of cases) {
		if (each.skip || each.destructive) continue
		const intent = emptyIntent()
		for (const step of each.steps) {
			const rule = derivedIntent(step.actionId) ?? overrideOf(step.actionId).intent
			if (!rule) {
				missing.add(step.actionId)
				continue
			}
			mergeIntent(intent, rule(step.options, context))
			if (step.alternative) mergeIntent(intent, rule(step.alternative, context))
		}
		each.intent = intent
	}
	if (missing.size > 0) {
		throw new Error(
			`No declared intent for ${[...missing].join(', ')}: add it to live/src/intent.ts or live/src/overrides.ts`,
		)
	}
}

export interface Selection {
	/** Globs on the case id, `*` for any run of characters. */
	only?: string[]
	category?: string[]
}

export interface Selected {
	run: LiveCase[]
	skipped: { case: LiveCase; reason: string }[]
}

function globToRegExp(glob: string): RegExp {
	const escaped = glob.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')
	return new RegExp(`^${escaped}$`)
}

export function selectCases(cases: LiveCase[], selection: Selection): Selected {
	const globs = selection.only?.map(globToRegExp)
	const run: LiveCase[] = []
	const skipped: Selected['skipped'] = []
	for (const each of cases) {
		if (globs && !globs.some((g) => g.test(each.id))) continue
		if (selection.category && !selection.category.includes(each.category)) continue
		if (each.destructive) skipped.push({ case: each, reason: `destructive: ${each.destructive}` })
		else if (each.skip) skipped.push({ case: each, reason: `precondition: ${each.skip}` })
		else run.push(each)
	}
	return { run, skipped }
}
