import type { CompanionOptionValues, JsonValue } from '@companion-module/base'
import type { Category, Definition, Definitions, OptionDefinition } from './definitions.ts'
import { overrideOf, tierOf, type Tier } from './overrides.ts'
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
}

export interface LiveCase {
	id: string
	category: Category
	tier: Tier
	tierReason?: string
	steps: CaseStep[]
	/** Checked after the last step and reported on its own; it never decides pass or fail. */
	feedback?: { feedbackId: string; options: Options }
	/** Listed but never pressed. */
	skip?: string
	notes: string[]
}

export const FADE_MS = 300

const SELECTOR_IDS = new Set(['sel', 'channel', 'src', 'dest', 'insert', 'tb', 'fx', 'mon', 'card', 'gpio'])
const FADE_IDS = new Set(['fadeDuration', 'fadeAlgorithm', 'fadeType'])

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

/** Definite choices only: a Toggle would make the expected value depend on what was there before. */
function definiteChoices(option: OptionDefinition): (string | number)[] {
	return (option.choices ?? []).filter((choice) => !/toggle/i.test(choice.label)).map((choice) => choice.id)
}

function generateStep(
	actionId: string,
	definition: Definition,
	sandbox: Sandbox,
	fadeMs: number,
	notes: string[],
): CaseStep {
	const options: Options = {}
	let alternative: Options | undefined
	for (const option of definition.options) {
		if (option.type === 'static-text') continue
		if (FADE_IDS.has(option.id)) {
			if (option.id === 'fadeDuration') options[option.id] = fadeMs
			continue
		}
		if (SELECTOR_IDS.has(option.id) && option.type === 'dropdown') {
			options[option.id] = pickSelector(option, sandbox, notes)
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
		for (const id of feedbackIds) {
			if (id in step.options) options[id] = step.options[id]
			if (id === 'comparison') options[id] = 'eq'
		}
		return { feedbackId, options }
	}
	return undefined
}

/** Every action the module defines, as Live Cases: families folded into one case each, plus one fade case per fading Set. */
export function planCases(definitions: Definitions, sandbox: Sandbox): LiveCase[] {
	const { actions, feedbacks, categories } = definitions
	const partners = new Set([
		...ADJUST_FAMILIES.map(([, undo]) => undo),
		...STORE_FAMILIES.map(([, , restore]) => restore),
	])
	const cases: LiveCase[] = []

	const makeCase = (id: string, actionIds: string[], fadeMs: number): LiveCase | undefined => {
		if (!actionIds.every((a) => actions[a])) return undefined
		const notes: string[] = []
		const steps = actionIds.map((a) => generateStep(a, actions[a], sandbox, fadeMs, notes))
		const primary = actionIds[0]
		const { tier, reason } = tierOf(primary)
		const skip = actionIds.map((a) => overrideOf(a).skip).find((s) => s !== undefined)
		return {
			id,
			category: categories[primary] ?? 'common',
			tier,
			...(reason && { tierReason: reason }),
			steps,
			...(skip && { skip }),
			notes,
		}
	}

	for (const actionId of Object.keys(actions)) {
		if (partners.has(actionId)) continue
		const adjust = ADJUST_FAMILIES.find(([a]) => a === actionId)
		const store = STORE_FAMILIES.find(([s]) => s === actionId)
		const actionIds = adjust ? [adjust[0], adjust[1]] : store ? [...store] : [actionId]
		const planned = makeCase(actionId, actionIds, 0)
		if (!planned) continue
		if (adjust) {
			const option = actions[actionId].options.find((o) => o.id === adjust[2])
			const magnitude = Math.max(
				option?.step ?? 1,
				Math.round(((option?.max ?? 10) * 0.1) / (option?.step ?? 1)) * (option?.step ?? 1),
			)
			planned.steps[0].delta = { option: adjust[2], magnitude }
		}
		if (!adjust && !store) {
			const feedback = matchFeedback(actions[actionId], planned.steps[0], feedbacks)
			if (feedback) planned.feedback = feedback
		}
		cases.push(planned)

		const fades = actions[actionId].options.some((o) => o.id === 'fadeDuration')
		if (fades && !adjust && !store) {
			const fade = makeCase(`${actionId}#fade`, [actionId], FADE_MS)
			if (fade) cases.push(fade)
		}
	}
	return cases
}

export interface Selection {
	/** Globs on the case id, `*` for any run of characters. */
	only?: string[]
	category?: string[]
	/** `disruptive` adds the disruptive cases to the safe ones. */
	tier?: 'safe' | 'disruptive'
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
		if (each.tier === 'never') skipped.push({ case: each, reason: `never: ${each.tierReason ?? ''}`.trim() })
		else if (each.tier === 'disruptive' && selection.tier !== 'disruptive') {
			skipped.push({ case: each, reason: `disruptive (${each.tierReason ?? ''}); needs --tier disruptive` })
		} else if (each.skip) skipped.push({ case: each, reason: `precondition: ${each.skip}` })
		else run.push(each)
	}
	return { run, skipped }
}
