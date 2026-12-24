import { vi } from 'vitest'
import type { CompanionOptionValues } from '@companion-module/base'
import { createFakeInstance, actionEvent, callbackContext, feedbackEvent } from '../../src/__tests__/mock/instance.ts'
import { createActions } from '../../src/actions/index.ts'
import { createFeedbacks } from '../../src/feedbacks/index.ts'
import { WingModel } from '../../src/models/types.ts'
import { kindOf, seedValue } from './classify.ts'

export interface RecordedSet {
	path: string
	value: number | string
	float: boolean
}

export interface Press {
	actionId: string
	options: CompanionOptionValues
	/** The option this press changed from its base, if any. */
	varied?: string
	sets: RecordedSet[]
}

export interface FeedbackRead {
	feedbackId: string
	options: CompanionOptionValues
	paths: string[]
}

export interface ActionInfo {
	id: string
	name: string
	hasFade: boolean
	optionIds: string[]
}

export interface Inventory {
	model: WingModel
	actions: ActionInfo[]
	presses: Press[]
	feedbacks: { id: string; name: string }[]
	feedbackReads: FeedbackRead[]
}

interface Field {
	id: string
	type: string
	default?: unknown
	choices?: { id: string | number }[]
	min?: number
	max?: number
	regex?: string
}

const MAX_PRESSES_PER_ACTION = 400

// The strips, sends and slots the plan prefers for a representative, so their presses get every value option.
const PREFERRED_CHOICES = [/\/ch\/40$/, /^ch:40$/, /\/bus\/16$/, /^bus:16$/, /\/mtx\/8$/, /^mtx:8$/, /\/fx\/4$/, /^4$/]

function defaults(fields: readonly Field[]): CompanionOptionValues {
	return Object.fromEntries(
		fields.filter((f) => f.default !== undefined).map((f) => [f.id, f.default]),
	) as CompanionOptionValues
}

function numberVariants(field: Field): number[] {
	const base = typeof field.default === 'number' ? field.default : 0
	if (field.min === undefined || field.max === undefined) return [base + 1]
	const span = field.max - field.min
	const whole = [field.min, field.max, base].every(Number.isInteger)
	return [field.min, field.min + span / 4, field.min + (span * 3) / 4, field.max].map((v) =>
		whole ? Math.round(v) : Math.round(v * 100) / 100,
	)
}

/** One option at a time away from `base`: each choice of a dropdown, a few values of a number, a probe text. */
function variants(
	fields: readonly Field[],
	base: CompanionOptionValues,
): { options: CompanionOptionValues; varied?: string }[] {
	const out: { options: CompanionOptionValues; varied?: string }[] = [{ options: base }]
	for (const field of fields) {
		if (field.id === 'fadeDuration') continue
		const values: unknown[] =
			field.type === 'dropdown'
				? (field.choices ?? []).map((c) => c.id)
				: field.type === 'multidropdown'
					? (field.choices ?? []).map((c) => [c.id])
					: field.type === 'number'
						? numberVariants(field)
						: field.type === 'textinput'
							? field.regex
								? ['50']
								: ['probe', '/ch/40/fdr']
							: field.type === 'checkbox'
								? [!field.default]
								: []
		for (const value of values)
			out.push({ options: { ...base, [field.id]: value } as CompanionOptionValues, varied: field.id })
	}
	return out
}

// Restore and undo act on what a store or an adjust left behind, so the partner is pressed first.
export function partnerOf(actionId: string, ids: readonly string[]): string | undefined {
	if (/(^|[-_])(restore|recall)([-_]|$)/.test(actionId)) {
		const store = actionId.replace(/restore|recall/, 'store')
		return ids.includes(store) ? store : undefined
	}
	if (!/(^|[-_])undo([-_]|$)/.test(actionId)) return undefined
	const words = (id: string): string[] =>
		id.split(/[-_]/).filter((w) => !['undo', 'delta', 'adjust', 'value'].includes(w))
	const own = words(actionId)
	return ids.find(
		(id) =>
			id !== actionId &&
			/(^|[-_])(delta|adjust)([-_]|$)/.test(id) &&
			!id.includes('undo') &&
			own.every((w) => words(id).includes(w)) &&
			words(id).length === own.length,
	)
}

function isPreferredChoice(value: unknown): boolean {
	const values = Array.isArray(value) ? value : [value]
	return values.some((v) => PREFERRED_CHOICES.some((re) => re.test(String(v))))
}

/**
 * Presses every action of the module on the mock desk, with each choice of each option, and places every feedback
 * the same way. Paths that an action reads at subscribe are seeded with a value of their kind first.
 */
export async function recordInventory(model: WingModel = WingModel.Compact): Promise<Inventory> {
	vi.useFakeTimers()
	const logger = globalThis.COMPANION_LOGGER
	// The presses try every option value, so the module's warnings about the odd ones are expected here.
	globalThis.COMPANION_LOGGER = () => {}
	try {
		return await record(model)
	} finally {
		globalThis.COMPANION_LOGGER = logger
		vi.useRealTimers()
	}
}

async function record(model: WingModel): Promise<Inventory> {
	const fake = createFakeInstance(model)
	const definitions = createActions(fake.desk) as Record<
		string,
		{
			name: string
			options: Field[]
			callback: (e: unknown, c: unknown) => unknown
			subscribe?: (e: unknown, c: unknown) => unknown
		}
	>
	const ids = Object.keys(definitions).filter((id) => definitions[id] !== undefined)
	const presses: Press[] = []

	const seedReads = async (actionId: string, options: CompanionOptionValues): Promise<string[]> => {
		fake.osc.read.mockClear()
		await definitions[actionId].subscribe?.(actionEvent(actionId, options), callbackContext)
		const paths = fake.osc.read.mock.calls.map(([path]) => path)
		for (const path of paths) {
			const seed = seedValue(kindOf(path), path)
			if (seed !== undefined && fake.state.get(path) === undefined) fake.setDesk(path, seed)
		}
		return paths
	}

	const pressOnce = async (actionId: string, options: CompanionOptionValues): Promise<RecordedSet[]> => {
		const partner = partnerOf(actionId, ids)
		try {
			const read = await seedReads(actionId, options)
			if (partner) {
				const partnerOptions = { ...defaults(definitions[partner].options), ...options }
				for (const path of await seedReads(partner, partnerOptions)) read.push(path)
				await definitions[partner].callback(actionEvent(partner, partnerOptions), callbackContext)
				// A restore of the value that is already there sends nothing, so the value moves after the store.
				for (const path of read) {
					const now = fake.state.get(path)?.[0]?.value
					if (typeof now === 'number') fake.setDesk(path, now - 7)
				}
			}
			fake.osc.set.mockClear()
			await definitions[actionId].callback(actionEvent(actionId, options), callbackContext)
			await vi.advanceTimersByTimeAsync(3000)
		} catch {
			// An option value the action refuses is no press.
			return []
		}
		return fake.osc.set.mock.calls.map(([path, value, opts]) => ({ path, value, float: opts?.float === true }))
	}

	for (const actionId of ids) {
		const fields = definitions[actionId].options
		const base = defaults(fields)
		const pressed = variants(fields, base).slice(0, MAX_PRESSES_PER_ACTION)
		for (const v of pressed) {
			presses.push({ actionId, options: v.options, varied: v.varied, sets: await pressOnce(actionId, v.options) })
		}
		// The defaults rarely point at a preferred strip, so the value options get varied once more on one.
		const preferredBases = pressed.filter((v) => v.varied && isPreferredChoice(v.options[v.varied]))
		const valueFields = fields.filter((f) => f.type === 'number' || f.type === 'textinput')
		let budget = MAX_PRESSES_PER_ACTION
		for (const preferred of preferredBases) {
			for (const v of variants(fields, preferred.options).slice(1)) {
				if (v.varied === preferred.varied || budget-- <= 0) continue
				presses.push({ actionId, options: v.options, varied: v.varied, sets: await pressOnce(actionId, v.options) })
				// A dropdown such as an EQ band's parameter decides which number option is the value.
				const field = fields.find((f) => f.id === v.varied)
				if (field?.type !== 'dropdown') continue
				for (const w of variants(valueFields, v.options).slice(1)) {
					if (budget-- <= 0) break
					presses.push({ actionId, options: w.options, varied: w.varied, sets: await pressOnce(actionId, w.options) })
				}
			}
			fake.clearState()
		}
		fake.clearState()
	}

	const feedbackDefinitions = createFeedbacks(fake.desk) as Record<
		string,
		{
			name: string
			options: Field[]
			callback: (e: unknown, c: unknown) => unknown
			subscribe?: (e: unknown, c: unknown) => unknown
			unsubscribe?: (e: unknown, c: unknown) => unknown
		}
	>
	const feedbackReads: FeedbackRead[] = []
	let n = 0
	for (const [feedbackId, definition] of Object.entries(feedbackDefinitions)) {
		if (!definition) continue
		const base = variants(definition.options, defaults(definition.options)).slice(0, MAX_PRESSES_PER_ACTION)
		// A send feedback needs both its source and its destination on a preferred strip, as an action press does.
		const onPreferred = base
			.filter((v) => v.varied && isPreferredChoice(v.options[v.varied]))
			.flatMap((s) => variants(definition.options, s.options).filter((v) => v.varied && v.varied !== s.varied))
		for (const v of [...base, ...onPreferred.slice(0, MAX_PRESSES_PER_ACTION)]) {
			fake.osc.read.mockClear()
			const event = { ...feedbackEvent(feedbackId, v.options), id: `fb-${n++}` }
			try {
				await definition.subscribe?.(event, callbackContext)
				await definition.callback(event, { type: 'feedback' })
			} catch {
				// A feedback that throws on a probe value still read its paths first.
			}
			const paths = new Set(fake.osc.read.mock.calls.map(([p]) => p))
			const byPath = (fake.feedbackPaths as unknown as { data: Map<string, Map<string, unknown>> }).data
			for (const [p, holders] of byPath) if (holders.has(event.id)) paths.add(p)
			await definition.unsubscribe?.(event, callbackContext)
			feedbackReads.push({ feedbackId, options: v.options, paths: [...paths] })
		}
	}

	return {
		model,
		actions: ids.map((id) => ({
			id,
			name: definitions[id].name,
			hasFade: definitions[id].options.some((f) => f.id === 'fadeDuration'),
			optionIds: definitions[id].options.map((f) => f.id),
		})),
		presses,
		feedbacks: Object.entries(feedbackDefinitions).map(([id, d]) => ({ id, name: d.name })),
		feedbackReads,
	}
}
