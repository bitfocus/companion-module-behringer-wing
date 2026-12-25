import type { CompanionOptionValues } from '@companion-module/base'
import { text } from '../console/wing-client.ts'
import type { AutoCtx, CheckResult, UnattendedCheck } from './checks.ts'
import { getOnce, until } from './readback.ts'
import { ms } from './reporter.ts'

const GROUP = '/ch/40/in/conn/grp'
const INPUT = '/ch/40/in/conn/in'
const OSCILLATOR_MUTE = '/io/in/OSC/1/mute'
const OSCILLATOR_LEVEL = '/io/in/OSC/1/osc/lvl'
const SELECTED = '/$ctl/$stat/selidx'
const FOLLOW_MS = 3000

interface Step {
	sets: [path: string, value: string][]
	want: boolean
	what: string
}

interface DrivenCase {
	name: string
	feedbackId: string
	options: CompanionOptionValues
	/** Every leaf the steps set; each goes back to its first value at the end. */
	paths: string[]
	steps: (start: Map<string, string>) => Step[]
	emulatorGap?: string
}

export const DRIVEN_CASES: readonly DrivenCase[] = [
	{
		name: 'Signal Present on Ch 40 from the oscillator',
		feedbackId: 'signal-present',
		options: { sel: '/ch/40', meter: 'in', threshold: -40 },
		paths: [GROUP, INPUT, OSCILLATOR_MUTE, OSCILLATOR_LEVEL],
		steps: () => [
			{ sets: [[GROUP, 'OFF']], want: false, what: 'Ch 40 input off' },
			{
				sets: [
					[OSCILLATOR_MUTE, '0'],
					[OSCILLATOR_LEVEL, '-10'],
					[INPUT, '1'],
					[GROUP, 'OSC'],
				],
				want: true,
				what: 'oscillator 1 at -10 dB',
			},
			{ sets: [[GROUP, 'OFF']], want: false, what: 'Ch 40 input off' },
		],
		emulatorGap: 'the Emulator carries no audio',
	},
	{
		name: 'Strip Selected follows a select on the console',
		feedbackId: 'strip-selected',
		options: { channel: '/ch/40' },
		paths: [SELECTED],
		steps: (start: Map<string, string>): Step[] => {
			const away = start.get(SELECTED) === '40' ? '39' : (start.get(SELECTED) ?? '1')
			return [
				...(away === '39' ? [{ sets: [[SELECTED, '39']] as Step['sets'], want: false, what: 'Ch 39 selected' }] : []),
				{ sets: [[SELECTED, '40']], want: true, what: 'Ch 40 selected' },
				{ sets: [[SELECTED, away]], want: false, what: `strip ${away} selected` },
			]
		},
	},
]

export const DRIVEN_PATHS: readonly string[] = [...new Set(DRIVEN_CASES.flatMap((c) => c.paths))]

/**
 * Sets over the native protocol, which the console reports to the module as a change at the desk.
 * @throws at the first step the feedback does not follow within 3 s
 */
async function follow(ctx: AutoCtx, c: DrivenCase, placed: { value: unknown }, steps: Step[]): Promise<string[]> {
	const seen: string[] = []
	for (const step of steps) {
		const t0 = performance.now()
		for (const [path, value] of step.sets) await ctx.native.set(path, value)
		const heard = await until(() => placed.value === step.want, FOLLOW_MS)
		if (heard === undefined) {
			const received = ctx.module.received(SELECTED)
			const raw = c.paths.includes(SELECTED) && received ? `; the module got ${JSON.stringify(received)}` : ''
			throw new Error(`${step.what}: ${c.feedbackId} stayed ${String(placed.value)} for ${FOLLOW_MS / 1000} s${raw}`)
		}
		seen.push(`${step.what} ${String(step.want)} ${ms(performance.now() - t0)}`)
	}
	return seen
}

async function runCase(ctx: AutoCtx, c: DrivenCase): Promise<CheckResult> {
	const base = {
		id: c.name,
		section: 'logic' as const,
		protocol: ctx.protocol,
		feedbackId: c.feedbackId,
		path: c.paths[0],
	}
	const line = (r: CheckResult, tail: string): CheckResult => {
		ctx.reporter.line({ outcome: r.outcome, cells: [c.name], tail, want: r.want, got: r.got })
		return r
	}
	if (!ctx.module.host.feedbackDefinitions[c.feedbackId])
		return line({ ...base, outcome: 'fail', note: `the module has no ${c.feedbackId}` }, `no ${c.feedbackId}`)
	if (c.paths.some((p) => ctx.quarantined.has(p)))
		return line({ ...base, outcome: 'skip', note: 'quarantined' }, 'skipped: quarantined')
	const start = new Map<string, string>()
	for (const path of c.paths) {
		const value = text(await getOnce(ctx.client, path))
		if (value === undefined) return line({ ...base, outcome: 'fail', want: 'an answer', got: 'none' }, `no ${path}`)
		start.set(path, value)
	}
	const placed = ctx.module.host.placeFeedback(c.feedbackId, c.options)
	const t0 = performance.now()
	try {
		await until(() => placed.value !== undefined, FOLLOW_MS)
		const seen = await follow(ctx, c, placed, c.steps(start))
		return line({ ...base, outcome: 'pass', note: seen.join('; '), ms: performance.now() - t0 }, seen.join(' · '))
	} catch (error) {
		const got = error instanceof Error ? error.message : String(error)
		if (ctx.emulator && c.emulatorGap)
			return line({ ...base, outcome: 'info', note: `known Emulator gap: ${c.emulatorGap}` }, c.emulatorGap)
		return line({ ...base, outcome: 'fail', want: 'the feedback follows each set', got }, got)
	} finally {
		placed.remove()
		// The input group last, so Ch 40 switches back to its own source in one step.
		for (const path of [...c.paths].reverse()) await ctx.native.set(path, start.get(path) as string)
	}
}

export const drivenFeedbacks: UnattendedCheck = {
	kind: 'unattended',
	name: 'console-driven feedbacks',
	run: async (ctx) => {
		const results: CheckResult[] = []
		for (const c of DRIVEN_CASES) results.push(await runCase(ctx, c))
		return results
	},
}
