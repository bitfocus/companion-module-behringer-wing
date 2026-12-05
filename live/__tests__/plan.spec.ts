import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startEmulator, type Emulator } from '../../emulator/src/index.ts'
import { startModuleHost, type ModuleHost } from '../../test/harness/module-host.ts'
import { readDefinitions, type Definitions } from '../src/definitions.ts'
import { planCases, selectCases, type LiveCase } from '../src/plan.ts'
import { overrideOf } from '../src/overrides.ts'
import { DEFAULT_SANDBOX } from '../src/sandbox.ts'
import { generatedVariant } from '../src/verification-doc.ts'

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
		expect(setLevel.destructive).toBeUndefined()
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
			src: ['/ch/40'],
			dest: '/bus/16',
		})
	})

	it('sends from two Sandbox sources at once where From takes several', () => {
		const sources = byId(planCases(definitions, DEFAULT_SANDBOX), 'set-send-fader#sources')
		expect(sources.steps[0]?.options).toMatchObject({ src: ['/ch/40', '/aux/8'], dest: '/bus/16' })
		expect(sources.intent?.sets).toEqual(['/ch/40/send/16/lvl', '/aux/8/send/16/lvl'])
		expect(byId(planCases(definitions, DEFAULT_SANDBOX), 'store-send-fader').steps[0]?.options.src).toBe('/ch/40')
	})

	it('runs the source settings on the Sandbox source and leaves copies and routing alone', () => {
		const cases = planCases(definitions, DEFAULT_SANDBOX)
		expect(byId(cases, 'set-source-name').intent?.sets).toEqual(['/io/in/USR/48/name'])
		for (const id of ['copy-source-names', 'copy-strip-settings', 'route-outputs']) {
			expect(byId(cases, id).skip).toBeDefined()
		}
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

	const idsOf = (prefix: string): string[] =>
		planCases(definitions, DEFAULT_SANDBOX)
			.map((c) => c.id)
			.filter((id) => id === prefix || id.startsWith(`${prefix}#`) || id.startsWith(`${prefix}@`))

	it('plans one case per Sandbox strip kind the selector offers, the first without a suffix', () => {
		expect(idsOf('set-fader')).toEqual([
			'set-fader',
			'set-fader#fade',
			'set-fader@aux',
			'set-fader@bus',
			'set-fader@mtx',
			'set-fader@main',
			'set-fader@dca',
		])
		expect(idsOf('set-gain')).toEqual(['set-gain', 'set-gain#fade', 'set-gain@aux'])
		expect(idsOf('set-panorama')).toHaveLength(6)
		expect(idsOf('set-gate-on')).toEqual(['set-gate-on', 'set-gate-on#toggle'])
		expect(idsOf('talkback-destination')).toEqual([
			'talkback-destination',
			'talkback-destination#toggle',
			'talkback-destination@mtx',
			'talkback-destination@main',
		])
	})

	it('runs every step of a family on the same strip', () => {
		const store = byId(planCases(definitions, DEFAULT_SANDBOX), 'store-fader@dca')
		expect(store.steps.map((s) => s.options.sel)).toEqual(['/dca/16', '/dca/16', '/dca/16'])
	})

	it('plans a send case per source and destination kind the WING has a send for', () => {
		expect(idsOf('set-send-fader')).toEqual([
			'set-send-fader',
			'set-send-fader#fade',
			'set-send-fader#sources',
			'set-send-fader@ch:mtx',
			'set-send-fader@ch:main',
			'set-send-fader@aux:bus',
			'set-send-fader@aux:mtx',
			'set-send-fader@aux:main',
			'set-send-fader@bus:bus',
			'set-send-fader@bus:mtx',
			'set-send-fader@bus:main',
			'set-send-fader@main:mtx',
		])
		expect(byId(planCases(definitions, DEFAULT_SANDBOX), 'set-send-fader@main:mtx').steps[0]?.options).toMatchObject({
			src: ['/main/4'],
			dest: '/mtx/8',
		})
		expect(idsOf('set-send-panorama')).toEqual([
			'set-send-panorama',
			'set-send-panorama#fade',
			'set-send-panorama#sources',
			'set-send-panorama@ch:mtx',
			'set-send-panorama@aux:bus',
			'set-send-panorama@aux:mtx',
		])
	})

	it('skips a bus sending to itself', () => {
		expect(byId(planCases(definitions, DEFAULT_SANDBOX), 'set-send-mute@bus:bus').skip).toMatch(/second Sandbox bus/)
	})

	it('plans one case per strip kind and sends bus to bus once the Sandbox has a second bus', () => {
		const cases = planCases(definitions, { ...DEFAULT_SANDBOX, strips: ['/ch/40', '/bus/15', '/bus/16'] })
		const ids = cases.map((c) => c.id)
		expect(ids.filter((id) => id.startsWith('set-fader'))).toEqual(['set-fader', 'set-fader#fade', 'set-fader@bus'])
		const busToBus = byId(cases, 'set-send-fader@bus:bus')
		expect(busToBus.skip).toBeUndefined()
		expect(busToBus.steps[0]?.options).toMatchObject({ src: ['/bus/15'], dest: '/bus/16' })
	})

	it('sets a known value, then presses Toggle twice', () => {
		const toggle = byId(planCases(definitions, DEFAULT_SANDBOX), 'set-mute#toggle')
		expect(toggle.toggle).toBe(true)
		expect(toggle.steps.map((s) => [s.options.sel, s.options.mute, s.toggle ?? false])).toEqual([
			['/ch/40', '1', false],
			['/ch/40', '-1', true],
			['/ch/40', '-1', true],
		])
		expect(idsOf('set-send-mute')).toContain('set-send-mute#toggle')
		expect(idsOf('set-mute')).not.toContain('set-mute@aux#toggle')
	})

	it('plans no Toggle case for a choice that only has toggle in its name', () => {
		expect(idsOf('set-gpio-mode')).toEqual(['set-gpio-mode'])
	})

	it('adjusts an EQ band frequency by one octave', () => {
		const step = byId(planCases(definitions, DEFAULT_SANDBOX), 'delta-eq-band').steps[0]
		expect(step?.options).toMatchObject({ parameter: 'frequency', frequency: 1 })
		expect(step?.delta).toEqual({ option: 'frequency', magnitude: 1 })
	})

	it('marks only actions that destroy what the snapshot cannot restore as destructive', () => {
		const cases = planCases(definitions, DEFAULT_SANDBOX)
		expect(byId(cases, 'set-solo').destructive).toBeUndefined()
		expect(byId(cases, 'recall-scene-by-number').destructive).toMatch(/scene/)
	})
})

describe('selectCases', () => {
	const ids = (cases: LiveCase[]): string[] => cases.map((c) => c.id)

	it('runs solo, talkback and monitor cases by default and never a destructive one', () => {
		const { run, skipped } = selectCases(planCases(definitions, DEFAULT_SANDBOX), {})
		expect(ids(run)).toEqual(
			expect.arrayContaining(['set-fader', 'set-solo', 'talkback-on', 'set-monitor-source-level']),
		)
		expect(ids(run)).not.toContain('recall-scene-by-number')
		expect(skipped.find((s) => s.case.id === 'recall-scene-by-number')?.reason).toMatch(/^destructive/)
	})

	it('skips an action whose leftovers the snapshot cannot restore', () => {
		const { skipped } = selectCases(planCases(definitions, DEFAULT_SANDBOX), {})
		expect(skipped.find((s) => s.case.id === 'add-marker')?.reason).toMatch(/cannot/)
		expect(skipped.find((s) => s.case.id === 'record-action')?.reason).toMatch(/file/)
	})

	it('narrows by glob and by category', () => {
		const plan = planCases(definitions, DEFAULT_SANDBOX)
		expect(ids(selectCases(plan, { only: ['set-fader', 'set-fader#*'] }).run)).toEqual(['set-fader', 'set-fader#fade'])
		expect(ids(selectCases(plan, { only: ['set-fader*@dca', '*#toggle'] }).run)).toContain('set-fader@dca')
		expect(ids(selectCases(plan, { only: ['*@main:*'] }).run)).toContain('set-send-mute@main:mtx')
		expect(ids(selectCases(plan, { category: ['matrix'] }).run).every((id) => id.startsWith('matrix_'))).toBe(true)
	})
})

describe('the verification table mapping', () => {
	it('maps only variants the plan generates, so every row it names can be reached', () => {
		const generated = new Map<string, Set<string>>()
		for (const planned of planCases(definitions, DEFAULT_SANDBOX)) {
			for (const step of planned.steps) {
				const seen = generated.get(step.actionId) ?? new Set()
				seen.add(generatedVariant(step.options, step.toggle))
				generated.set(step.actionId, seen)
			}
		}
		const unreachable = Object.keys(definitions.actions).flatMap((actionId) =>
			Object.keys(overrideOf(actionId).docVariants ?? {})
				.filter((variant) => !generated.get(actionId)?.has(variant))
				.map((variant) => `${actionId}: ${variant}`),
		)
		expect(unreachable).toEqual([])
	})
})
