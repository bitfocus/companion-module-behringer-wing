import { appendFileSync, existsSync, readFileSync } from 'node:fs'
import type { Protocol } from '../../src/config.ts'
import { press } from '../console/console-module.ts'
import { text } from '../console/wing-client.ts'
import type { AutoCtx, CheckResult, UnattendedCheck } from './checks.ts'
import { getOnce, pollUntil, shows, until } from './readback.ts'
import { ms } from './reporter.ts'
import { getDeskModel } from '../../src/models/index.ts'
import { WingModel } from '../../src/models/types.ts'
import { getAllVariables, variablesByPath } from '../../src/variables/index.ts'

const variables = variablesByPath(getAllVariables(getDeskModel(WingModel.Compact)))

export interface Stats {
	n: number
	median: number
	p95: number
	max: number
}

export function stats(samples: readonly number[]): Stats | undefined {
	if (samples.length === 0) return undefined
	const sorted = [...samples].sort((a, b) => a - b)
	const at = (q: number): number => sorted[Math.min(sorted.length - 1, Math.ceil(q * sorted.length) - 1)]
	return { n: sorted.length, median: at(0.5), p95: at(0.95), max: sorted[sorted.length - 1] }
}

export interface Metric {
	id: string
	label: string
	/** Warn above these, in ms. */
	median: number
	p95: number
}

export const METRICS: Record<string, Metric> = {
	T1: { id: 'T1', label: 'action → applied', median: 30, p95: 100 },
	T2: { id: 'T2', label: 'change → feedback', median: 50, p95: 150 },
	T3: { id: 'T3', label: 'change → variable', median: 50, p95: 150 },
	T4: { id: 'T4', label: 'Get round trip', median: 5, p95: 20 },
	T5: { id: 'T5', label: 'burst 500 Gets', median: 50, p95: 100 },
	T6: { id: 'T6', label: 'startup → Ok', median: 3000, p95: 6000 },
	T7: { id: 'T7', label: 'startup → variables filled', median: 6000, p95: 8000 },
	T8: { id: 'T8', label: 'fade 1 s end error', median: 100, p95: 200 },
}

export interface TimingRecord {
	id: string
	protocol: Protocol
	combination: string
	stats: Stats
	at: string
}

/** Warnings for the stats: above a threshold, or 1.5× the median of the last five runs on the same combination. */
export function warnings(metric: Metric, s: Stats, history: readonly TimingRecord[]): string[] {
	const out: string[] = []
	if (s.median > metric.median) out.push(`median ${ms(s.median)} > ${ms(metric.median)}`)
	if (s.p95 > metric.p95) out.push(`p95 ${ms(s.p95)} > ${ms(metric.p95)}`)
	const last = history.slice(-5).map((h) => h.stats.median)
	const usual = stats(last)?.median
	if (usual !== undefined && last.length >= 3 && s.median > usual * 1.5)
		out.push(`median 1.5× the last runs (${ms(usual)})`)
	return out
}

export function readHistory(file: string): TimingRecord[] {
	if (!existsSync(file)) return []
	return readFileSync(file, 'utf8')
		.split('\n')
		.filter(Boolean)
		.map((l) => JSON.parse(l) as TimingRecord)
}

export function appendHistory(file: string, records: readonly TimingRecord[]): void {
	for (const r of records) appendFileSync(file, JSON.stringify(r) + '\n')
}

export interface Sampled {
	id: string
	samples: number[]
	warning?: string
}

export const FADER = '/ch/40/fdr'
export const MUTE = '/ch/40/mute'

/** T1, T2/T3, T4 and T5 on Ch 40; the first sample of each is a warm-up and is dropped. */
export function timingSamplers(quick: boolean): UnattendedCheck & { sampled: Sampled[] } {
	const sampled: Sampled[] = []
	const n = (full: number): number => (quick ? Math.max(5, Math.round(full / 5)) : full) + 1
	return {
		kind: 'unattended',
		name: 'timing',
		sampled,
		run: async (ctx: AutoCtx) => {
			const results: CheckResult[] = []
			const t1: number[] = []
			ctx.allow([FADER])
			const original = await getOnce(ctx.client, FADER)
			try {
				for (let i = 0; i < n(30); i++) {
					const want = i % 2 === 0 ? -20 : -6
					const start = performance.now()
					await press(ctx.module, 'set-fader', { sel: '/ch/40', level: want, fadeDuration: 0 })
					const r = await pollUntil(ctx.client, FADER, (reply) => shows(FADER, want, reply))
					if (r.ok) t1.push(performance.now() - start)
				}
			} finally {
				ctx.allow([])
			}
			if (original) ctx.client.set(FADER, { type: 'f', value: Number(original.args[2]?.value ?? -144) })
			sampled.push({ id: 'T1', samples: t1.slice(1) })

			const t2: number[] = []
			const t3: number[] = []
			const mute = ctx.plan.feedbackClasses.find((f) => f.path === MUTE)
			if (mute?.feedbackId) {
				const placed = ctx.module.host.placeFeedback(mute.feedbackId, mute.options ?? {})
				await until(() => placed.value !== undefined, 3000)
				const start = text(await getOnce(ctx.client, MUTE)) ?? '0'
				const variable = variables.get(MUTE)?.[0]?.variableId ?? ''
				for (let i = 0; i < n(30); i++) {
					const value = (Number(start) + i + 1) % 2
					const before = JSON.stringify(placed.value)
					const varBefore = ctx.module.host.variables[variable]
					const t0 = performance.now()
					await ctx.native.set(MUTE, String(value))
					const fb = await until(() => JSON.stringify(placed.value) !== before, 2000)
					const v = await until(() => ctx.module.host.variables[variable] !== varBefore, 500)
					if (fb !== undefined) t2.push(fb)
					if (v !== undefined) t3.push(performance.now() - t0)
				}
				await ctx.native.set(MUTE, start)
				await pollUntil(ctx.client, MUTE, (r) => text(r) === start, 1000)
				placed.remove()
			}
			sampled.push({ id: 'T2', samples: t2.slice(1) }, { id: 'T3', samples: t3.slice(1) })

			const t4: number[] = []
			for (let i = 0; i < n(50); i++) {
				const t0 = performance.now()
				if (await getOnce(ctx.client, FADER)) t4.push(performance.now() - t0)
			}
			sampled.push({ id: 'T4', samples: t4.slice(1) })

			const t5: number[] = []
			const leaves = [
				'fdr',
				'mute',
				'pan',
				'name',
				'col',
				'led',
				'icon',
				'$solo',
				'proc',
				'wid',
				'eq/on',
				'dyn/on',
				'gate/on',
			]
			const paths = Array.from({ length: 500 }, (_, i) => `/ch/${(i % 40) + 1}/${leaves[Math.floor(i / 40)]}`)
			let unanswered = 0
			for (let i = 0; i < (quick ? 2 : 4); i++) {
				const t0 = performance.now()
				const replies = await Promise.all(paths.map(async (p) => getOnce(ctx.client, p, 500)))
				t5.push(performance.now() - t0)
				unanswered = Math.max(unanswered, replies.filter((r) => !r).length)
			}
			const warning = unanswered > 0 ? `${unanswered} of 500 Gets got no answer` : undefined
			sampled.push({ id: 'T5', samples: t5.slice(1), warning })
			if (warning) {
				results.push({ id: 'T5', section: 'timing', protocol: ctx.protocol, outcome: 'warn', note: warning })
			}
			return results
		},
	}
}
