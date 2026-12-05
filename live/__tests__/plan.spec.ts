import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startEmulator, type Emulator } from '../../emulator/src/index.ts'
import { startModuleHost, type ModuleHost } from '../../test/harness/module-host.ts'
import { readDefinitions, type Definitions } from '../src/definitions.ts'
import { planCases, selectCases, type LiveCase } from '../src/plan.ts'
import { DEFAULT_SANDBOX } from '../src/sandbox.ts'

let emulator: Emulator
let host: ModuleHost
let definitions: Definitions

beforeAll(async () => {
	emulator = await startEmulator({ model: 'compact' })
	host = await startModuleHost({
		consolePort: emulator.port,
		config: { model: 'compact' as never, prefetchVariablesOnStartup: false },
		passTime: async (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
		deviceDetector: false,
	})
	definitions = readDefinitions(host.instance)
})
afterAll(async () => {
	await host.stop()
	await emulator.stop()
})

const byId = (cases: LiveCase[], id: string): LiveCase => {
	const found = cases.find((c) => c.id === id)
	if (!found) throw new Error(`no case ${id}`)
	return found
}

describe('planCases', () => {
	it('sets a Sandbox fader with no fade', () => {
		const setLevel = byId(planCases(definitions, DEFAULT_SANDBOX), 'set-fader')
		expect(setLevel.tier).toBe('safe')
		expect(setLevel.steps).toHaveLength(1)
		expect(setLevel.steps[0]).toMatchObject({ actionId: 'set-fader', options: { sel: '/ch/40', fadeDuration: 0 } })
	})

	it('adds one fade case for an action that fades', () => {
		const fade = byId(planCases(definitions, DEFAULT_SANDBOX), 'set-fader#fade')
		expect(fade.steps[0]?.options.fadeDuration).toBeGreaterThan(0)
	})

	it('runs Adjust and then Undo as one case', () => {
		const cases = planCases(definitions, DEFAULT_SANDBOX)
		expect(byId(cases, 'fader-delta').steps.map((s) => s.actionId)).toEqual(['fader-delta', 'undo-fader-delta'])
		expect(cases.some((c) => c.id === 'undo-fader-delta')).toBe(false)
	})

	it('runs Store, a change and Restore as one case', () => {
		expect(byId(planCases(definitions, DEFAULT_SANDBOX), 'store-fader').steps.map((s) => s.actionId)).toEqual([
			'store-fader',
			'set-fader',
			'restore-fader',
		])
	})

	it('targets a send from a Sandbox strip to a Sandbox bus', () => {
		expect(byId(planCases(definitions, DEFAULT_SANDBOX), 'set-send-fader').steps[0]?.options).toMatchObject({
			src: '/ch/40',
			dest: '/bus/16',
		})
	})

	it('points free-text OSC paths into the Sandbox', () => {
		expect(byId(planCases(definitions, DEFAULT_SANDBOX), 'set-osc-value').steps[0]?.options.path).toBe('/ch/40/fdr')
	})

	it('follows a changed Sandbox', () => {
		const cases = planCases(definitions, { ...DEFAULT_SANDBOX, strips: ['/ch/12', '/bus/3'] })
		expect(byId(cases, 'set-fader').steps[0]?.options.sel).toBe('/ch/12')
		expect(byId(cases, 'set-send-fader').steps[0]?.options.dest).toBe('/bus/3')
	})

	it('matches the feedback that shows the value an action sets', () => {
		expect(byId(planCases(definitions, DEFAULT_SANDBOX), 'set-mute').feedback).toMatchObject({
			feedbackId: 'mute',
			options: { sel: '/ch/40' },
		})
	})

	it('keeps the risk tiers', () => {
		const cases = planCases(definitions, DEFAULT_SANDBOX)
		expect(byId(cases, 'set-solo').tier).toBe('disruptive')
		expect(byId(cases, 'recall-scene-by-number').tier).toBe('never')
	})
})

describe('selectCases', () => {
	const ids = (cases: LiveCase[]): string[] => cases.map((c) => c.id)

	it('runs only safe cases by default and lists the others as skipped', () => {
		const { run, skipped } = selectCases(planCases(definitions, DEFAULT_SANDBOX), {})
		expect(ids(run)).toContain('set-fader')
		expect(ids(run)).not.toContain('set-solo')
		expect(skipped.find((s) => s.case.id === 'set-solo')?.reason).toMatch(/--tier disruptive/)
		expect(skipped.find((s) => s.case.id === 'recall-scene-by-number')?.reason).toMatch(/never/)
	})

	it('adds disruptive cases on request but never the never tier', () => {
		const { run } = selectCases(planCases(definitions, DEFAULT_SANDBOX), { tier: 'disruptive' })
		expect(ids(run)).toContain('set-solo')
		expect(ids(run)).not.toContain('recall-scene-by-number')
	})

	it('narrows by glob and by category', () => {
		const plan = planCases(definitions, DEFAULT_SANDBOX)
		expect(ids(selectCases(plan, { only: ['set-fader*'] }).run)).toEqual(['set-fader', 'set-fader#fade'])
		expect(ids(selectCases(plan, { category: ['matrix'] }).run).every((id) => id.startsWith('matrix_'))).toBe(true)
	})
})
