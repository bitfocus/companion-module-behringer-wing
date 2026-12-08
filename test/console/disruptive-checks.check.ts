import type { CompanionOptionValues } from '@companion-module/base'
import { DELAY_TIME_RANGES } from '../../src/handlers/tap-tempo.ts'
import { describeReply, pause, readBack, registerCases, type CaseContext, type ConsoleCase } from './harness.ts'
import { numeric, text, type OscArg } from './wing-client.ts'

// Local inputs 5 to 7 feed no strip on the test console, and Card input 7 none either.
const SOURCE = '/io/in/LCL/5'
const SOURCE_PARAMS = ['name', 'col', 'icon', 'tags']
const sourceLeaves = (...sources: string[]): string[] => sources.flatMap((s) => SOURCE_PARAMS.map((p) => `${s}/${p}`))

const outLeaves = (group: string, from: number, to: number): string[] =>
	Array.from({ length: to - from + 1 }, (_, n) => [
		`/io/out/${group}/${from + n}/grp`,
		`/io/out/${group}/${from + n}/in`,
	]).flat()

const STRIPS = [
	...Array.from({ length: 40 }, (_, n) => `/ch/${n + 1}`),
	...Array.from({ length: 8 }, (_, n) => `/aux/${n + 1}`),
	...Array.from({ length: 16 }, (_, n) => `/bus/${n + 1}`),
	...Array.from({ length: 4 }, (_, n) => `/main/${n + 1}`),
]
const MX8_LEVELS = STRIPS.map((s) => `${s}/send/MX8/lvl`)

const i = (value: number): OscArg => ({ type: 'i', value })

async function press(ctx: CaseContext, action: string, options: CompanionOptionValues): Promise<string[]> {
	const m = await ctx.startModule()
	await m.press(action, options)
	await pause(500)
	return m.problems()
}

function logRow(ctx: CaseContext, problems: string[], expectWarning = false): void {
	ctx.record({
		path: 'module log',
		actual: problems.join(' / ') || 'clean',
		outcome: problems.length > 0 === expectWarning ? 'pass' : 'fail',
	})
}

const TAP_FX = 4

function tapTempoCase(model: string): ConsoleCase {
	const time = `/fx/${TAP_FX}/time`
	return {
		name: `FX Tap Tempo: ${model}`,
		tier: 'disruptive',
		group: 'open-check',
		run: async (ctx) => {
			ctx.client.set(`/fx/${TAP_FX}/mdl`, { type: 's', value: model })
			await pause(500)
			const m = await ctx.startModule()
			const taps: number[] = []
			for (let n = 0; n < 4; n++) {
				await m.press('fx-tap-tempo', { fx: String(TAP_FX) })
				taps.push(Date.now())
				await pause(200)
			}
			await pause(300)
			const range = DELAY_TIME_RANGES.get(model) ?? { min: 0, max: 0 }
			const average = (taps[taps.length - 1] - taps[0]) / (taps.length - 1)
			const want = Math.min(range.max, Math.max(range.min, average))
			const reply = await ctx.client.get(time).catch(() => undefined)
			const got = numeric(reply) ?? Number.parseFloat(text(reply) ?? '')
			ctx.record({
				path: time,
				expected: `${Math.round(want)} ms, the tap interval`,
				actual: describeReply(reply),
				outcome: Math.abs(got - want) <= 30 ? 'pass' : 'fail',
				note: `model ${text(await ctx.client.get(`/fx/${TAP_FX}/mdl`).catch(() => undefined)) ?? '(no answer)'}`,
			})
			logRow(ctx, m.problems())
		},
	}
}

const cases: ConsoleCase[] = [
	...['ST-DL', 'DEL/REV', 'TAP-DL', 'TAPE-DL'].map(tapTempoCase),
	{
		name: 'Source colour: raw sets',
		tier: 'disruptive',
		group: 'open-check',
		sandbox: [`${SOURCE}/col`],
		run: async (ctx) => {
			for (const n of [9, 1, 12]) {
				ctx.client.set(`${SOURCE}/col`, i(n))
				await pause(250)
				const reply = await ctx.client.get(`${SOURCE}/col`)
				ctx.record({
					path: `${SOURCE}/col`,
					expected: `,i ${n} -> ${n}`,
					actual: describeReply(reply),
					outcome: text(reply) === String(n) ? 'pass' : 'fail',
					note: 'strips: ,i 9 sets colour 9',
				})
			}
		},
	},
	{
		name: 'Set Source Name, Colour, Icon and Tags',
		tier: 'disruptive',
		group: 'open-check',
		sandbox: sourceLeaves(SOURCE),
		run: async (ctx) => {
			const src = { group: 'LCL', source: 5 }
			const m = await ctx.startModule()
			await m.press('set-source-name', { ...src, name: 'LiveRun' })
			await m.press('set-source-colour', { ...src, colour: '9' })
			await m.press('set-source-icon', { ...src, icon: '7' })
			await m.press('set-source-tags', { ...src, tags: 'LiveRun' })
			await pause(500)
			for (const row of await readBack(ctx, [
				{ path: `${SOURCE}/name`, value: 'LiveRun' },
				{ path: `${SOURCE}/col`, value: '9' },
				{ path: `${SOURCE}/icon`, value: '7' },
				{ path: `${SOURCE}/tags`, value: 'LiveRun' },
			]))
				ctx.record(row)
			logRow(ctx, m.problems())
		},
	},
	{
		name: 'Source name and tags longer than the schema allows',
		tier: 'disruptive',
		group: 'open-check',
		sandbox: sourceLeaves(SOURCE),
		run: async (ctx) => {
			const name = 'ABCDEFGHIJKLMNOPQRSTUVWX'
			const tags = Array.from({ length: 30 }, (_, n) => `#${n + 1}`).join(',')
			const problems = await press(ctx, 'set-source-name', { group: 'LCL', source: 5, name })
			ctx.record({
				path: `${SOURCE}/name`,
				expected: `${name.length} characters`,
				actual: describeReply(await ctx.client.get(`${SOURCE}/name`)),
				outcome: 'info',
			})
			await press(ctx, 'set-source-tags', { group: 'LCL', source: 5, tags })
			const tagReply = text(await ctx.client.get(`${SOURCE}/tags`)) ?? ''
			ctx.record({
				path: `${SOURCE}/tags`,
				expected: `${tags.length} characters: ${tags}`,
				actual: `${tagReply.length} characters: ${tagReply}`,
				outcome: 'info',
			})
			logRow(ctx, problems)
		},
	},
	{
		name: 'Output parameters',
		tier: 'disruptive',
		group: 'open-check',
		run: async (ctx) => {
			ctx.record({
				path: '/io/out/CRD/1',
				expected: 'grp and in only',
				actual: (await ctx.client.node('/io/out/CRD/1', '*')).trim(),
				outcome: 'info',
			})
		},
	},
	{
		name: 'Copy Source Names',
		tier: 'disruptive',
		group: 'open-check',
		sandbox: sourceLeaves(SOURCE, '/io/in/LCL/7', '/io/in/CRD/7'),
		run: async (ctx) => {
			ctx.client.set(`${SOURCE}/name`, { type: 's', value: 'LiveRun' })
			ctx.client.set(`${SOURCE}/col`, i(9))
			ctx.client.set(`${SOURCE}/icon`, i(7))
			ctx.client.set(`${SOURCE}/tags`, { type: 's', value: '#1' })
			await pause(300)
			const problems = await press(ctx, 'copy-source-names', {
				from: 'LCL',
				fromStart: 5,
				to: ['LCL', 'CRD'],
				toStart: 7,
				count: 1,
				name: true,
				colour: true,
				icon: true,
				tags: true,
			})
			const want = new Map<string, string>()
			for (const p of SOURCE_PARAMS) want.set(p, text(await ctx.client.get(`${SOURCE}/${p}`)) ?? '')
			for (const target of ['/io/in/LCL/7', '/io/in/CRD/7']) {
				for (const row of await readBack(
					ctx,
					SOURCE_PARAMS.map((p) => ({ path: `${target}/${p}`, value: want.get(p) ?? '' })),
				))
					ctx.record(row)
			}
			logRow(ctx, problems)
		},
	},
	{
		name: 'Route Outputs: two groups',
		tier: 'disruptive',
		group: 'open-check',
		sandbox: [...outLeaves('CRD', 15, 16), ...outLeaves('USB', 15, 16)],
		run: async (ctx) => {
			const problems = await press(ctx, 'route-outputs', {
				src: 'LCL',
				srcStart: 5,
				to: ['CRD', 'USB'],
				outStart: 15,
				count: 2,
			})
			for (const row of await readBack(
				ctx,
				['CRD', 'USB'].flatMap((g) => [
					{ path: `/io/out/${g}/15/grp`, value: 'LCL' },
					{ path: `/io/out/${g}/15/in`, value: '5' },
					{ path: `/io/out/${g}/16/grp`, value: 'LCL' },
					{ path: `/io/out/${g}/16/in`, value: '6' },
				]),
			))
				ctx.record(row)
			logRow(ctx, problems)
		},
	},
	{
		name: 'Route Outputs: stereo bus counts each side',
		tier: 'disruptive',
		group: 'open-check',
		sandbox: outLeaves('CRD', 3, 4),
		run: async (ctx) => {
			const problems = await press(ctx, 'route-outputs', {
				src: 'BUS',
				srcStart: 31,
				to: ['CRD'],
				outStart: 3,
				count: 2,
			})
			for (const row of await readBack(ctx, [
				{ path: '/io/out/CRD/3/grp', value: 'BUS' },
				{ path: '/io/out/CRD/3/in', value: '31' },
				{ path: '/io/out/CRD/4/grp', value: 'BUS' },
				{ path: '/io/out/CRD/4/in', value: '32' },
			]))
				ctx.record(row)
			logRow(ctx, problems)
		},
	},
	{
		name: 'Route Outputs: Off keeps in',
		tier: 'disruptive',
		group: 'open-check',
		sandbox: outLeaves('CRD', 1, 2),
		run: async (ctx) => {
			const m = await ctx.startModule()
			await m.press('route-outputs', { src: 'LCL', srcStart: 5, to: ['CRD'], outStart: 1, count: 2 })
			await pause(300)
			await m.press('route-outputs', { src: 'OFF', srcStart: 1, to: ['CRD'], outStart: 1, count: 2 })
			await pause(500)
			for (const row of await readBack(ctx, [
				{ path: '/io/out/CRD/1/grp', value: 'OFF' },
				{ path: '/io/out/CRD/1/in', value: '5' },
				{ path: '/io/out/CRD/2/grp', value: 'OFF' },
				{ path: '/io/out/CRD/2/in', value: '6' },
			]))
				ctx.record(row)
			logRow(ctx, m.problems())
		},
	},
	{
		name: 'Route Outputs: 16 outputs in one press',
		tier: 'disruptive',
		group: 'open-check',
		sandbox: outLeaves('CRD', 1, 16),
		run: async (ctx) => {
			const problems = await press(ctx, 'route-outputs', {
				src: 'A',
				srcStart: 1,
				to: ['CRD'],
				outStart: 1,
				count: 16,
			})
			const expectations = Array.from({ length: 16 }, (_, n) => [
				{ path: `/io/out/CRD/${n + 1}/grp`, value: 'A' },
				{ path: `/io/out/CRD/${n + 1}/in`, value: String(n + 1) },
			]).flat()
			const rows = await readBack(ctx, expectations)
			const wrong = rows.filter((r) => r.outcome === 'fail')
			ctx.record({
				path: '32 sets to /io/out/CRD/1-16',
				expected: 'all applied',
				actual: `${rows.length - wrong.length} applied`,
				outcome: wrong.length === 0 ? 'pass' : 'fail',
				note: wrong.map((r) => `${r.path} got ${r.actual}`).join(', ') || undefined,
			})
			logRow(ctx, problems)
		},
	},
	{
		name: 'Sends from several sources: 68 levels to Matrix 8',
		tier: 'disruptive',
		group: 'open-check',
		sandbox: MX8_LEVELS,
		run: async (ctx) => {
			const m = await ctx.startModule()
			for (const [level, fadeDuration] of [
				[-60, 0],
				[-50, 500],
			] as const) {
				await m.press('set-send-fader', { src: STRIPS, dest: '/mtx/8', level, fadeDuration })
				await pause(fadeDuration + 500)
				const sets = m.sent.filter((s) => s.address.endsWith('/send/MX8/lvl') && s.args.length > 0).length
				const rows = await readBack(
					ctx,
					MX8_LEVELS.map((path) => ({ path, value: level })),
				)
				const wrong = rows.filter((r) => r.outcome === 'fail')
				ctx.record({
					path: `${STRIPS.length} sends to Matrix 8 at ${level} dB, fade ${fadeDuration} ms`,
					expected: 'all applied',
					actual: `${rows.length - wrong.length} applied, ${sets} sets sent so far`,
					outcome: wrong.length === 0 ? 'pass' : 'fail',
					note: wrong.map((r) => `${r.path} got ${r.actual}`).join(', ') || undefined,
				})
			}
			logRow(ctx, m.problems())
		},
	},
]

registerCases(cases)
