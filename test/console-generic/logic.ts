import type { CompanionOptionValues } from '@companion-module/base'
import type { AutoCtx, CheckResult, UnattendedCheck } from './checks.ts'
import { isSet } from '../console/sandbox.ts'
import { parseNodeDump } from '../console/node-dump.ts'
import { text } from '../console/wing-client.ts'
import { APPLY_TIMEOUT_MS, describe, getOnce, POLL_MS, pollUntil, press, shows, sleep, until } from './readback.ts'
import { ms } from './reporter.ts'

interface LogicStep {
	actionId: string
	options: CompanionOptionValues
	/** The value the path must show after the press; `prepared` is the text `prepare` returned. */
	expect?: number | 'prepared' | ((value: number) => boolean)
	describe?: string
}

interface LogicCase {
	name: string
	path: string
	/** The module starts from its cached value of `path`, as a restore or an adjust does. */
	fromCache?: boolean
	/** What the module may set, when more than `path`. */
	allow?: string[]
	actions: string[]
	/** Runner sets inside the Sandbox before the first press. */
	prepare?: (ctx: AutoCtx) => Promise<string>
	steps: LogicStep[]
	/** Polled after the last step until it returns undefined; otherwise the case fails with what it returned. */
	settled?: (ctx: AutoCtx) => Promise<string | undefined>
}

const SEL = { sel: '/ch/40' }
const FADER = '/ch/40/fdr'

// Only where the result depends on what the console answers: a readback of the stored or adjusted value.
export const LOGIC_CASES: readonly LogicCase[] = [
	{
		name: 'Store → move → Restore fader',
		path: FADER,
		fromCache: true,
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
		fromCache: true,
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
		fromCache: true,
		actions: ['store-panorama', 'set-panorama', 'restore-panorama'],
		steps: [
			{ actionId: 'set-panorama', options: { ...SEL, pan: -40, fadeDuration: 0 }, expect: -40 },
			{ actionId: 'store-panorama', options: SEL },
			{ actionId: 'set-panorama', options: { ...SEL, pan: 30, fadeDuration: 0 }, expect: 30 },
			{ actionId: 'restore-panorama', options: { ...SEL, fadeDuration: 0 }, expect: -40 },
		],
	},
	{
		name: 'Send OSC: a float and a text on a fader',
		path: FADER,
		actions: ['send-osc'],
		steps: [
			{ actionId: 'send-osc', options: { path: FADER, type: 'float', value: '-15' }, expect: -15 },
			{ actionId: 'send-osc', options: { path: FADER, type: 'string', value: '-25' }, expect: -25 },
		],
	},
	{
		name: 'Copy the EQ of Ch 39 to Ch 40',
		path: '/ch/40/eq/mdl',
		allow: ['/ch/40/eq'],
		actions: ['copy-strip-settings'],
		// Ch 39 is only read. Ch 40 gets another EQ model first, so the copy has something to change.
		prepare: async (ctx: AutoCtx): Promise<string> => {
			const source = text(await getOnce(ctx.client, '/ch/39/eq/mdl')) ?? 'STD'
			const other = source === 'SOUL' ? 'E88' : 'SOUL'
			ctx.client.set('/ch/40/eq/mdl', { type: 's', value: other })
			await pollUntil(ctx.client, '/ch/40/eq/mdl', (r) => text(r) === other)
			return source
		},
		steps: [
			{
				actionId: 'copy-strip-settings',
				options: { sections: ['eq'], src: '/ch/39', dest: ['/ch/40'] },
				expect: 'prepared',
			},
		],
		settled: async (ctx: AutoCtx): Promise<string | undefined> => {
			const leaves = async (node: string): Promise<Map<string, string>> =>
				new Map(parseNodeDump(node, await ctx.client.node(node, '*')).map((l) => [l.path.slice(node.length), l.value]))
			const [source, copy] = await Promise.all([leaves('/ch/39/eq'), leaves('/ch/40/eq')])
			const differ = [...source].filter(([leaf, value]) => copy.get(leaf) !== value)
			if (source.size === 0) return 'no EQ leaves on Ch 39'
			return differ.length === 0
				? undefined
				: `${differ.length} of ${source.size} EQ leaves differ, such as ${differ[0][0]}: ${copy.get(differ[0][0]) ?? 'none'} for ${differ[0][1]}`
		},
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
	ctx.allow(c.allow ?? [c.path])
	const blockedBefore = ctx.module.blocked.length
	const sentBefore = ctx.module.sent.length
	const start = performance.now()
	try {
		const prepared = c.prepare ? await c.prepare(ctx) : ''
		for (const step of c.steps) {
			if (c.fromCache) await until(() => ctx.module.received(c.path) !== undefined, 1000)
			await press(ctx.module, step.actionId, step.options)
			if (step.expect === undefined) continue
			const expect = step.expect
			const ok =
				typeof expect === 'function'
					? (r: Parameters<typeof shows>[2]) => r !== undefined && expect(Number(r.args[2]?.value))
					: expect === 'prepared'
						? (r: Parameters<typeof shows>[2]) => text(r) === prepared
						: (r: Parameters<typeof shows>[2]) => shows(c.path, expect, r)
			const result = await pollUntil(ctx.client, c.path, ok)
			if (!result.ok) {
				const want =
					typeof expect === 'function'
						? (step.describe ?? 'a change')
						: expect === 'prepared'
							? prepared
							: String(expect)
				return line(
					{ ...base, outcome: 'fail', want, got: describe(result.last) },
					`after ${step.actionId}`,
					want,
					describe(result.last),
				)
			}
		}
		if (c.settled) {
			let mismatch = await c.settled(ctx)
			const end = performance.now() + APPLY_TIMEOUT_MS
			while (mismatch !== undefined && performance.now() < end) {
				await sleep(POLL_MS * 10)
				mismatch = await c.settled(ctx)
			}
			if (mismatch !== undefined)
				return line({ ...base, outcome: 'fail', want: 'a full copy', got: mismatch }, '', 'a full copy', mismatch)
		}
	} finally {
		ctx.allow([])
	}
	const blocked = ctx.module.blocked.slice(blockedBefore)
	if (blocked.length > 0) {
		const got = blocked.map((b) => b.address).join(', ')
		return line({ ...base, outcome: 'fail', want: 'no blocked set', got }, 'blocked', 'no blocked set', got)
	}
	const sent = ctx.module.sent.slice(sentBefore)
	const unsent = (c.allow ?? []).filter((a) => !sent.some((m) => m.address === a && isSet(m.args)))
	if (unsent.length > 0) {
		const got = 'nothing sent'
		return line(
			{ ...base, outcome: 'fail', want: `a set on ${unsent.join(', ')}`, got },
			'',
			`a set on ${unsent.join(', ')}`,
			got,
		)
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
