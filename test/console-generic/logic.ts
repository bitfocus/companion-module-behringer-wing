import type { CompanionOptionValues } from '@companion-module/base'
import type { AutoCtx, CheckResult, UnattendedCheck } from './checks.ts'
import { describe, getOnce, pollUntil, press, shows, until } from './readback.ts'
import { ms } from './reporter.ts'

interface LogicStep {
	actionId: string
	options: CompanionOptionValues
	/** The value the path must show after the press; `back` is the value before the first step. */
	expect?: number | 'back' | ((before: number) => boolean)
	describe?: string
}

interface LogicCase {
	name: string
	path: string
	actions: string[]
	steps: LogicStep[]
}

const SEL = { sel: '/ch/40' }
const FADER = '/ch/40/fdr'

// Only where the result depends on what the console answers: a readback of the stored or adjusted value.
export const LOGIC_CASES: readonly LogicCase[] = [
	{
		name: 'Store → move → Restore fader',
		path: FADER,
		actions: ['store-fader', 'set-fader', 'restore-fader'],
		steps: [
			{ actionId: 'set-fader', options: { ...SEL, level: -12, fadeDuration: 0 }, expect: -12 },
			{ actionId: 'store-fader', options: SEL },
			{ actionId: 'set-fader', options: { ...SEL, level: -30, fadeDuration: 0 }, expect: -30 },
			{ actionId: 'restore-fader', options: { ...SEL, fadeDuration: 0 }, expect: -12 },
		],
	},
	{
		name: 'Adjust from -oo and Undo',
		path: FADER,
		actions: ['set-fader', 'fader-delta', 'undo-fader-delta'],
		steps: [
			{ actionId: 'set-fader', options: { ...SEL, level: -144, fadeDuration: 0 }, expect: -144 },
			{
				actionId: 'fader-delta',
				options: { ...SEL, delta: 6, fadeDuration: 0 },
				expect: (v) => v > -100,
				describe: 'audible',
			},
			{ actionId: 'undo-fader-delta', options: { ...SEL, fadeDuration: 0 }, expect: -144 },
		],
	},
	{
		name: 'Store → move → Restore pan',
		path: '/ch/40/pan',
		actions: ['store-panorama', 'set-panorama', 'restore-panorama'],
		steps: [
			{ actionId: 'set-panorama', options: { ...SEL, pan: -40, fadeDuration: 0 }, expect: -40 },
			{ actionId: 'store-panorama', options: SEL },
			{ actionId: 'set-panorama', options: { ...SEL, pan: 30, fadeDuration: 0 }, expect: 30 },
			{ actionId: 'restore-panorama', options: { ...SEL, fadeDuration: 0 }, expect: -40 },
		],
	},
]

function known(ctx: AutoCtx, c: LogicCase): string | undefined {
	const defined = ctx.module.host.actionDefinitions
	const missing = c.actions.filter((a) => !defined[a])
	if (missing.length) return `the module has no ${missing.join(', ')}`
	for (const step of c.steps) {
		const definition = defined[step.actionId]
		const fields = new Set(definition ? definition.options.map((f) => f.id) : [])
		const unknown = Object.keys(step.options).filter((o) => !fields.has(o))
		if (unknown.length) return `${step.actionId} has no option ${unknown.join(', ')}`
	}
	return undefined
}

async function runCase(ctx: AutoCtx, c: LogicCase): Promise<CheckResult> {
	const base = {
		id: c.name,
		section: 'logic' as const,
		protocol: ctx.protocol,
		path: c.path,
		actionId: c.actions.join(' '),
	}
	const line = (r: CheckResult, tail: string, want?: string, got?: string): CheckResult => {
		ctx.reporter.line({ outcome: r.outcome, cells: [c.name], tail, want, got })
		return r
	}
	const why = known(ctx, c)
	if (why) return line({ ...base, outcome: 'fail', note: why }, why)
	if (ctx.quarantined.has(c.path))
		return line({ ...base, outcome: 'skip', note: 'quarantined' }, 'skipped: quarantined')
	ctx.allow([c.path])
	const start = performance.now()
	try {
		const first = await getOnce(ctx.client, c.path)
		const back = Number(first?.args[2]?.value ?? 0)
		for (const step of c.steps) {
			// The module starts a restore or an adjust from its cache, so it has to hold the console's value first.
			await until(() => ctx.module.received(c.path) !== undefined, 1000)
			await press(ctx.module, step.actionId, step.options)
			if (step.expect === undefined) continue
			const expect = step.expect
			const ok =
				typeof expect === 'function'
					? (r: Parameters<typeof shows>[2]) => r !== undefined && expect(Number(r.args[2]?.value))
					: (r: Parameters<typeof shows>[2]) => shows(c.path, expect === 'back' ? back : expect, r)
			const result = await pollUntil(ctx.client, c.path, ok)
			if (!result.ok) {
				const want = typeof expect === 'function' ? (step.describe ?? 'a change') : String(expect)
				return line(
					{ ...base, outcome: 'fail', want, got: describe(result.last) },
					`after ${step.actionId}`,
					want,
					describe(result.last),
				)
			}
		}
	} finally {
		ctx.allow([])
	}
	const elapsed = performance.now() - start
	return line({ ...base, outcome: 'pass', ms: elapsed }, ms(elapsed))
}

export const moduleLogic: UnattendedCheck = {
	kind: 'unattended',
	name: 'module logic',
	run: async (ctx) => {
		const results: CheckResult[] = []
		for (const c of LOGIC_CASES) results.push(await runCase(ctx, c))
		return results
	},
}
