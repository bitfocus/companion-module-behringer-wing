import { beforeAll, describe, expect, test } from 'vitest'
import { WingModel } from '../../src/models/types.ts'
import { recordInventory, partnerOf, type Inventory } from './record.ts'
import { effectOf } from './effects.ts'
import { LOGIC_CASES } from './logic.ts'
import { buildPlan, manifest, type Plan } from './plan.ts'
import { setPaths } from './session.ts'

let inventory: Inventory
let plan: Plan

beforeAll(async () => {
	inventory = await recordInventory(WingModel.Compact)
	plan = buildPlan(inventory)
}, 60_000)

describe('the generic console plan', () => {
	test('every action has a class or a named exemption', () => {
		expect(plan.uncoveredActions).toEqual([])
		const covered = new Set([...plan.classes.flatMap((c) => c.actions), ...plan.actionExemptions.map((e) => e.id)])
		expect(inventory.actions.filter((a) => !covered.has(a.id)).map((a) => a.id)).toEqual([])
	})

	test('every feedback has a class or a named exemption', () => {
		const covered = new Set([
			...plan.feedbackClasses.flatMap((c) => c.feedbacks),
			...plan.feedbackExemptions.map((e) => e.id),
		])
		expect(inventory.feedbacks.filter((f) => !covered.has(f.id)).map((f) => f.id)).toEqual([])
	})

	test('every unattended representative is a plain set with at least two steps', () => {
		for (const c of plan.classes.filter((c) => c.tier === 'unattended')) {
			expect(c.path, c.key).toBeDefined()
			expect(effectOf(c.path as string), c.path).toBe('set')
			expect(c.steps.length, c.key).toBeGreaterThanOrEqual(2)
		}
		for (const c of plan.feedbackClasses.filter((c) => c.tier === 'unattended')) {
			expect(effectOf(c.path as string), c.path).toBe('set')
		}
	})

	test('no unattended check can press an action that saves, deletes, recalls a scene or needs media', () => {
		const unplain = new Set(
			inventory.presses.filter((p) => p.sets.some((s) => effectOf(s.path) !== 'set')).map((p) => p.actionId),
		)
		expect([...unplain].sort()).toEqual(
			expect.arrayContaining(['delete-marker', 'delete-session', 'format-card', 'recall-scene-by-name', 'save-now']),
		)
		const pressed = [
			...plan.classes
				.filter((c) => c.tier === 'unattended')
				.flatMap((c) => [c.actionId, ...c.alternatives.map((a) => a.actionId)]),
			...LOGIC_CASES.flatMap((c) => c.actions),
			'set-fader',
		]
		expect(pressed.filter((id) => id === undefined || unplain.has(id))).toEqual([])
		const paths = [
			...plan.classes.flatMap((c) => [c.path, ...c.alternatives.map((a) => a.path)]),
			...plan.feedbackClasses.flatMap((c) => [c.path, ...c.alternatives.map((a) => a.path)]),
			...setPaths(plan),
		].filter((p): p is string => p !== undefined)
		expect(paths.filter((p) => effectOf(p) !== 'set')).toEqual([])
	})

	test('every class that saves, deletes or recalls a scene is attended and has its own key', () => {
		const special = plan.classes.filter((c) => c.effect !== 'set')
		expect(special.map((c) => c.needs).sort()).toEqual(expect.arrayContaining(['delete', 'save', 'scene']))
		for (const c of special) {
			expect(c.tier, c.key).toBe('attended')
			expect(c.key, c.key).toContain(c.effect)
			expect(c.path, c.key).toBeUndefined()
		}
		const deletes = plan.classes.filter((c) => c.needs === 'delete').flatMap((c) => c.actions)
		expect(deletes.sort()).toEqual(['delete-marker', 'delete-session', 'format-card'])
		const scenes = plan.classes.filter((c) => c.needs === 'scene').flatMap((c) => c.actions)
		expect(scenes).toEqual(expect.arrayContaining(['recall-scene-by-name', 'recall-scene-by-number']))
		expect(plan.classes.filter((c) => c.needs === 'save').flatMap((c) => c.actions)).toEqual(['save-now'])
	})

	test('the paths that save, delete or recall are named so', () => {
		expect(effectOf('/cards/wlive/1/$ctl/formatsdcard')).toBe('delete')
		expect(effectOf('/cards/wlive/2/$ctl/deletesession')).toBe('delete')
		expect(effectOf('/$ctl/cfg/$savenow')).toBe('save')
		expect(effectOf('/$ctl/lib/$action')).toBe('scene')
		expect(effectOf('/some/future/$storescene')).toBe('save')
		expect(effectOf('/ch/40/fdr')).toBe('set')
		expect(effectOf('/dca/16/mute')).toBe('set')
		expect(plan.sweep.filter((p) => effectOf(p) === 'delete')).toEqual(
			expect.arrayContaining(['/cards/wlive/1/$ctl/formatsdcard']),
		)
	})

	test('the gain of Ch 40 is open to the unattended run now', () => {
		const gain = plan.classes.find((c) => c.key === 'linear number $')
		expect(gain?.tier).toBe('unattended')
		expect(gain?.path).toBe('/ch/40/in/set/$g')
		expect(plan.classes.filter((c) => c.tier === 'unattended').length).toBeGreaterThan(17)
	})

	test('the snapshot takes every path a proof may set, alternatives included', () => {
		const taken = new Set(setPaths(plan))
		const paths = [
			...plan.classes
				.filter((c) => c.tier === 'unattended')
				.flatMap((c) => [c.path, ...c.alternatives.map((a) => a.path)]),
			...plan.feedbackClasses.flatMap((c) => [c.path, ...c.alternatives.map((a) => a.path)]),
		].filter((p): p is string => p !== undefined)
		expect(paths.filter((p) => !taken.has(p))).toEqual([])
		expect(taken.has('/bus/16/$solo')).toBe(true)
		expect(taken.has('/ch/40/in/set/$g')).toBe(true)
	})

	test('a class without a representative says why', () => {
		for (const c of [...plan.classes, ...plan.feedbackClasses].filter((c) => !c.path && c.tier !== 'observe')) {
			expect(c.reason, c.key).toBeTruthy()
		}
	})

	test('the class manifest', async () => {
		await expect(manifest(plan)).toMatchFileSnapshot('./classes.snap')
	})

	test('restore and undo are pressed after their partner', () => {
		const ids = inventory.actions.map((a) => a.id)
		expect(partnerOf('restore-fader', ids)).toBe('store-fader')
		expect(partnerOf('undo-fader-delta', ids)).toBe('fader-delta')
		expect(partnerOf('undo-osc-adjust', ids)).toBe('adjust-osc-value')
		expect(partnerOf('matrix_direct_in_recall_fader', ids)).toBe('matrix_direct_in_store_fader')
		expect(partnerOf('matrix_direct_in_undo_delta_fader', ids)).toBe('matrix_direct_in_delta_fader')
	})
})
