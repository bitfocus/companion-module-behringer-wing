import { beforeAll, describe, expect, test } from 'vitest'
import { WingModel } from '../../src/models/types.ts'
import { recordInventory, partnerOf, type Inventory } from './record.ts'
import { buildPlan, manifest, mayRunnerSet, type Plan } from './plan.ts'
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

	test('every unattended representative sets only what the runner may set', () => {
		for (const c of plan.classes.filter((c) => c.tier === 'unattended')) {
			expect(c.path, c.key).toBeDefined()
			expect(mayRunnerSet(c.path as string), c.path).toBe(true)
			expect(c.steps.length, c.key).toBeGreaterThanOrEqual(2)
		}
		for (const c of plan.feedbackClasses.filter((c) => c.tier === 'unattended')) {
			expect(mayRunnerSet(c.path as string), c.path).toBe(true)
		}
	})

	test('DCA 16 is never a representative, and the shared preamp only with consent', () => {
		const all = [...plan.classes, ...plan.feedbackClasses]
		expect(all.map((c) => c.path ?? '').filter((p) => p.startsWith('/dca/16'))).toEqual([])
		const unattended = all.filter((c) => c.tier === 'unattended').map((c) => c.path ?? '')
		expect(unattended.filter((p) => p.startsWith('/ch/40/in/set/$'))).toEqual([])
	})

	test('no representative or alternative sets a send to a bus or matrix outside the Sandbox', () => {
		const paths = [
			...plan.classes.flatMap((c) => [c.path ?? '', ...c.alternatives.map((a) => a.path)]),
			...plan.feedbackClasses.flatMap((c) => [c.path ?? '', ...c.alternatives.map((a) => a.path)]),
		]
		expect(paths.filter((p) => /\/send\/(?!(16|MX8)(\/|$))/.test(p))).toEqual([])
		expect(mayRunnerSet('/ch/40/send/1/mode')).toBe(false)
		expect(mayRunnerSet('/bus/16/send/MX1/lvl')).toBe(false)
		expect(mayRunnerSet('/ch/40/send/16/mode')).toBe(true)
		expect(mayRunnerSet('/bus/16/send/MX8/lvl')).toBe(true)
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
