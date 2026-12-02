import { describe, expect, it } from 'vitest'
import type { SomeCompanionActionInputField } from '@companion-module/base'
import { createFakeInstance } from '../../__tests__/mock/instance.js'
import { createActions } from '../../actions/index.js'
import { GetFeedbacksList } from '../../feedbacks/index.js'
import { getAllVariables } from '../../variables/index.js'
import { WingModel } from '../../models/types.js'
import { GetPresets } from '../index.js'

interface PresetRef {
	presetId: string
	kind: 'action' | 'feedback'
	id: string
	options: Record<string, unknown>
}

interface LoosePreset {
	style: { text?: string }
	steps: {
		down: { actionId: string; options: Record<string, unknown> }[]
		up: { actionId: string; options: Record<string, unknown> }[]
	}[]
	feedbacks: { feedbackId: string; options: Record<string, unknown> }[]
}

interface LooseGroup {
	id: string
	presets: string[]
}

function load(model: WingModel) {
	const fake = createFakeInstance(model)
	const [sections, definitions] = GetPresets(fake.self)
	const presets = definitions as unknown as Record<string, LoosePreset>
	const actions = createActions(fake.self) as Record<string, { options: SomeCompanionActionInputField[] }>
	const feedbacks = GetFeedbacksList(fake.self) as Record<string, { options: SomeCompanionActionInputField[] }>

	const refs: PresetRef[] = []
	for (const [presetId, preset] of Object.entries(presets)) {
		for (const step of preset.steps) {
			for (const a of [...step.down, ...step.up]) {
				refs.push({ presetId, kind: 'action', id: a.actionId, options: a.options })
			}
		}
		for (const f of preset.feedbacks) {
			refs.push({ presetId, kind: 'feedback', id: f.feedbackId, options: f.options })
		}
	}

	const groups = sections.flatMap((s) => s.definitions as unknown as LooseGroup[])
	const definitionOf = (ref: PresetRef) => (ref.kind === 'action' ? actions[ref.id] : feedbacks[ref.id])
	return { fake, sections, groups, presets, refs, definitionOf }
}

const models = [WingModel.Full, WingModel.Compact, WingModel.Rack]

describe.each(models)('presets for the %s desk', (model) => {
	const { fake, sections, groups, presets, refs, definitionOf } = load(model)

	it('only reference actions and feedbacks the module defines', () => {
		const missing = refs.filter((ref) => !definitionOf(ref)).map((ref) => `${ref.presetId}: ${ref.kind} ${ref.id}`)
		expect(missing).toEqual([])
	})

	it('only set options that exist on the action or feedback', () => {
		const unknown = refs.flatMap((ref) => {
			const ids = new Set(definitionOf(ref)?.options.map((o) => o.id))
			return Object.keys(ref.options)
				.filter((key) => !ids.has(key))
				.map((key) => `${ref.presetId}: ${ref.id}.${key}`)
		})
		expect(unknown).toEqual([])
	})

	it('only use dropdown values the dropdown offers and numbers within range', () => {
		const invalid = refs.flatMap((ref) =>
			(definitionOf(ref)?.options ?? []).flatMap((field) => {
				if (!(field.id in ref.options)) return []
				const value = ref.options[field.id]
				if (field.type === 'dropdown' && !field.allowCustom) {
					const ids = field.choices.map((c) => c.id)
					return ids.includes(value as string) ? [] : [`${ref.presetId}: ${ref.id}.${field.id}=${String(value)}`]
				}
				if (field.type === 'number') {
					const n = value as number
					return n >= field.min && n <= field.max ? [] : [`${ref.presetId}: ${ref.id}.${field.id}=${n}`]
				}
				return []
			}),
		)
		expect(invalid).toEqual([])
	})

	it('list every preset in exactly one group, and only presets that exist', () => {
		const listed = groups.flatMap((g) => g.presets)
		expect(new Set(listed).size).toBe(listed.length)
		expect([...listed].sort()).toEqual(Object.keys(presets).sort())
	})

	it('use unique section ids and group ids', () => {
		const sectionIds = sections.map((s) => s.id)
		const groupIds = groups.map((g) => g.id)
		expect(new Set(sectionIds).size).toBe(sectionIds.length)
		expect(new Set(groupIds).size).toBe(groupIds.length)
	})

	it.each([
		['ch-mute', 'channels'],
		['aux-mute', 'auxes'],
		['bus-mute', 'busses'],
		['mtx-mute', 'matrices'],
		['main-mute', 'mains'],
		['dca-mute', 'dcas'],
		['ch-boost-center', 'channels'],
		['aux-boost-center', 'auxes'],
	] as const)('group %s has one preset per strip on the desk', (groupId, countKey) => {
		expect(groups.find((g) => g.id === groupId)?.presets).toHaveLength(fake.model[countKey])
	})

	it('offers no Sends on Fader preset for DCAs, which have no sends', () => {
		expect(Object.keys(presets).filter((id) => id.startsWith('dca') && id.endsWith('-sof'))).toEqual([])
	})

	it('point the strip presets at the matching strip', () => {
		expect(refs.find((r) => r.presetId === 'ch12-mute')?.options.sel).toBe('/ch/12')
		expect(refs.find((r) => r.presetId === 'mtx3-solo')?.options.sel).toBe('/mtx/3')
		expect(refs.find((r) => r.presetId === 'bus16-sof')?.options.channel).toBe('/bus/16')
	})

	it('show the strip name from a variable the module defines', () => {
		const variableIds = new Set(getAllVariables(fake.model).map((v) => v.variableId))
		const used = Object.values(presets).flatMap((p) =>
			[...(p.style.text ?? '').matchAll(/\$\(wing:([^)]+)\)/g)].map((m) => m[1]),
		)
		expect(used.length).toBeGreaterThan(0)
		expect(used.filter((id) => !variableIds.has(id))).toEqual([])
	})
})

describe('control presets', () => {
	const { presets, refs, definitionOf } = load(WingModel.Full)

	it.each(['lights-bright', 'lights-dark'])('%s sets every light, so none fall back to an empty value', (presetId) => {
		const ref = refs.find((r) => r.presetId === presetId)!
		const textFields = definitionOf(ref)
			.options.filter((o) => o.type === 'textinput')
			.map((o) => o.id)
		expect(textFields.filter((id) => !(id in ref.options))).toEqual([])
	})

	it('pairs each talkback button with the feedback for the same talkback', () => {
		for (const tb of ['A', 'B']) {
			const preset = presets[`talkback-${tb.toLowerCase()}`]
			expect(preset.steps[0].down[0].options.tb).toBe(tb)
			expect(preset.feedbacks[0].options.tb).toBe(tb)
		}
	})
})

describe('FX presets (#244)', () => {
	const { groups, presets } = load(WingModel.Full)

	it('offer a tap tempo button for each of the 16 FX slots', () => {
		expect(groups.find((g) => g.id === 'fx-tap-tempo')?.presets).toEqual(
			Array.from({ length: 16 }, (_, i) => `fx${i + 1}-tap-tempo`),
		)
	})

	it('tap the slot and blink in its tempo on the same button', () => {
		const preset = presets['fx12-tap-tempo']
		expect(preset.style.text).toBe('TAP FX 12')
		expect(preset.steps).toEqual([{ down: [{ actionId: 'fx-tap-tempo', options: { fx: '12' } }], up: [] }])
		expect(preset.feedbacks.map((f) => [f.feedbackId, f.options])).toEqual([['fx-tempo', { fx: '12' }]])
	})
})
