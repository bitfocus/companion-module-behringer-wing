import { describeReply, pause, registerCases, type CaseContext, type ConsoleCase } from './harness.ts'
import { numeric, text, type OscArg, type Reply } from './wing-client.ts'

const CH = '/ch/40'

const i = (value: number): OscArg => ({ type: 'i', value })
const f = (value: number): OscArg => ({ type: 'f', value })
const s = (value: string): OscArg => ({ type: 's', value })
const argText = (a: OscArg): string => `,${a.type} ${String(a.value)}`

/** `extra` is every other message the console sent meanwhile. */
async function setAndRead(
	ctx: CaseContext,
	path: string,
	arg: OscArg,
): Promise<{ reply: Reply | undefined; extra: string[] }> {
	const extra: string[] = []
	const stop = ctx.client.listen((r) => {
		if (r.address !== path) extra.push(`${r.address} ${r.args.map((a) => String(a.value)).join(' ')}`)
	})
	ctx.client.set(path, arg)
	await pause(250)
	const reply = await ctx.client.get(path).catch(() => undefined)
	stop()
	return { reply, extra }
}

function info(ctx: CaseContext, path: string, sent: string, actual: string, note?: string): void {
	ctx.record({ path, expected: sent, actual, outcome: 'info', note })
}

function expectValue(
	ctx: CaseContext,
	path: string,
	sent: string,
	reply: Reply | undefined,
	want: string | number,
	note?: string,
	tolerance = 0.05,
): void {
	const ok =
		typeof want === 'string'
			? text(reply) === want
			: Math.abs((numeric(reply) ?? Number.parseFloat(text(reply) ?? '')) - want) <= tolerance
	ctx.record({
		path,
		expected: `${sent} -> ${want}`,
		actual: describeReply(reply),
		outcome: ok ? 'pass' : 'fail',
		note,
	})
}

/** Reads a node's `,s #` answer, one child per line. */
function describe(desc: string): Map<string, { value: string; readOnly: boolean; range: string }> {
	const result = new Map<string, { value: string; readOnly: boolean; range: string }>()
	for (const line of desc.split('\n')) {
		const m = /^\s+(\S+)\s+(\S*)\s+(r\/o\s+)?(.*)$/.exec(line)
		if (m) result.set(m[1], { value: m[2], readOnly: Boolean(m[3]), range: m[4].trim() })
	}
	return result
}

const cases: ConsoleCase[] = [
	{
		name: 'Send OSC argument types: raw sets',
		tier: 'safe',
		group: 'open-check',
		run: async (ctx) => {
			for (const [path, arg] of [
				[`${CH}/fdr`, f(-6)],
				[`${CH}/fdr`, i(-8)],
				[`${CH}/fdr`, s('-9.5')],
				[`${CH}/mute`, f(0)],
				[`${CH}/mute`, f(1)],
				[`${CH}/mute`, f(-1)],
				[`${CH}/mute`, i(-1)],
				[`${CH}/send/16/mode`, f(0)],
				[`${CH}/send/16/mode`, i(2)],
				[`${CH}/send/16/mode`, s('PRE')],
				[`${CH}/eq/1f`, i(8030)],
				[`${CH}/eq/1f`, i(500)],
				[`${CH}/eq/1f`, f(8030)],
				[`${CH}/eq/1g`, i(3)],
				[`${CH}/col`, i(0)],
				[`${CH}/col`, f(5)],
			] as const) {
				const before = await ctx.client.get(path)
				const { reply, extra } = await setAndRead(ctx, path, arg)
				info(
					ctx,
					path,
					`${describeReply(before)} then ${argText(arg)}`,
					describeReply(reply),
					extra.length ? `console sent ${extra.join('; ')}` : undefined,
				)
			}
		},
	},
	{
		name: 'Send OSC argument types: bad sets and hash paths',
		tier: 'safe',
		group: 'open-check',
		run: async (ctx) => {
			for (const [path, arg] of [
				[`${CH}/fdr`, s('abc')],
				[`${CH}/nosuch`, i(1)],
				[`${CH}/send/16/mode`, s('NOPE')],
				[`${CH}/fdr`, f(99)],
			] as const) {
				const { reply, extra } = await setAndRead(ctx, path, arg)
				info(
					ctx,
					path,
					argText(arg),
					describeReply(reply),
					extra.length ? `console sent ${extra.join('; ')}` : 'no other message from the console',
				)
			}
			const hash = await ctx.client
				.request('/#f50f69f8', [], { replyAddress: '/#f50f69f8', retries: 0 })
				.catch(() => undefined)
			const plain = hash ? undefined : await ctx.client.get('/ch/1/mute').catch(() => undefined)
			const heard: string[] = []
			const stop = ctx.client.listen((r) => heard.push(r.address))
			ctx.client.sendRaw('/#f50f69f8')
			await pause(400)
			stop()
			info(
				ctx,
				'/#f50f69f8 (Channel 1 mute, WRP p.19)',
				'get',
				hash ? describeReply(hash) : `no answer on the hash address; answers on: ${heard.join(', ') || 'none'}`,
				plain ? `/ch/1/mute reads ${describeReply(plain)}` : undefined,
			)
		},
	},
	{
		name: 'Send OSC argument types: through the module',
		tier: 'safe',
		group: 'open-check',
		oscOnly: 'checks the OSC argument types the module sends; over the native protocol it sends native values',
		run: async (ctx) => {
			const m = await ctx.startModule()
			const value = m.host.placeFeedback('osc-value', { path: `${CH}/fdr` })
			for (const [type, v, path, want] of [
				['auto', '-7', `${CH}/fdr`, -7],
				// The console ignores an int on a float parameter (see the raw sets), so the fader stays where Auto put it.
				['int', '-11', `${CH}/fdr`, -7],
				['float', '-13.5', `${CH}/fdr`, -13.5],
				['string', '-15', `${CH}/fdr`, -15],
				['auto', '0', `${CH}/mute`, '0'],
				['auto', '1', `${CH}/mute`, '1'],
				['auto', 'GRP', `${CH}/send/16/mode`, 'GRP'],
			] as const) {
				const from = m.sent.length
				await m.press('send-osc', { path, type, value: v })
				await pause(300)
				const sent = m.sent
					.slice(from)
					.filter((x) => x.args.length > 0)
					.map((x) => x.args.map(argText).join(' '))
				expectValue(ctx, path, `Send OSC ${type} "${v}" (sent ${sent.join(', ')})`, await ctx.client.get(path), want)
			}
			await m.press('send-osc', { path: `${CH}/fdr`, type: 'none', value: '' })
			await pause(300)
			ctx.record({
				path: 'feedback osc-value',
				expected: 'shows the reply to the None (get) press',
				actual: JSON.stringify(value.value),
				outcome: value.value === undefined ? 'fail' : 'info',
				note: `module log: ${m.problems().join(' / ') || 'clean'}`,
			})
		},
	},
	{
		name: 'EQ band limits of the main and matrix EQ',
		tier: 'safe',
		group: 'open-check',
		run: async (ctx) => {
			for (const node of ['/main/1/eq', '/mtx/8/eq', '/bus/16/eq', `${CH}/eq`]) {
				const d = describe(await ctx.client.node(node, '#'))
				const bands = [...d.entries()].filter(([k]) => /^[l1-6h][gfq]$/.test(k) || k === 'tilt')
				const ranges = [...new Set(bands.map(([k, v]) => `${k.slice(-1)} ${v.range}`))]
				info(ctx, node, '#', ranges.join('; '))
			}
			for (const [arg, want] of [
				[f(20000), 20000],
				[f(20), 20],
				[f(25000), 20000],
				[f(10), 20],
			] as const) {
				expectValue(ctx, '/mtx/8/eq/1f', argText(arg), (await setAndRead(ctx, '/mtx/8/eq/1f', arg)).reply, want)
			}
		},
	},
	{
		name: 'Adjust ranges: -90 dB reads as -oo',
		tier: 'safe',
		group: 'open-check',
		run: async (ctx) => {
			for (const v of [-80, -89.9, -90, -90.5, -100, -144]) {
				const { reply } = await setAndRead(ctx, `${CH}/fdr`, f(v))
				info(ctx, `${CH}/fdr`, argText(f(v)), describeReply(reply))
			}
			const m = await ctx.startModule()
			ctx.client.set(`${CH}/fdr`, s('-oo'))
			await pause(200)
			await m.press('fader-delta', { sel: CH, delta: 6, fadeDuration: 0 })
			await pause(400)
			expectValue(ctx, `${CH}/fdr`, 'fdr -oo, then Adjust Fader Level +6', await ctx.client.get(`${CH}/fdr`), -84)
			const gain = describe(await ctx.client.node(`${CH}/in/set`, '#')).get('$g')
			info(
				ctx,
				`${CH}/in/set/$g`,
				'# (read only)',
				`${gain?.value} ${gain?.range}`,
				'Channel 40 takes AES50 A 45, a remote preamp',
			)
		},
	},
	{
		name: 'Monitor PFL dim range',
		tier: 'safe',
		group: 'open-check',
		run: async (ctx) => {
			const reply = await ctx.client.get('/cfg/mon/1/pfldim')
			const d = describe(await ctx.client.node('/cfg/mon/1', '#')).get('pfldim')
			info(
				ctx,
				'/cfg/mon/1/pfldim',
				'get',
				reply.args.map((a) => argText(a)).join(' '),
				`# says ${d?.value} ${d?.range}`,
			)
		},
	},
	{
		name: 'Send panorama while the pan link is on',
		tier: 'safe',
		group: 'open-check',
		run: async (ctx) => {
			for (const link of [0, 1, 2]) {
				ctx.client.set(`${CH}/send/16/plink`, i(link))
				await pause(200)
				const pan = describe(await ctx.client.node(`${CH}/send/16`, '#')).get('pan')
				const { reply } = await setAndRead(ctx, `${CH}/send/16/pan`, f(30))
				info(
					ctx,
					`${CH}/send/16/pan`,
					`plink ${link}, then ,f 30`,
					describeReply(reply),
					`# lists pan as ${pan?.readOnly ? 'read-only' : 'writable'}`,
				)
				ctx.client.set(`${CH}/send/16/pan`, f(0))
				await pause(100)
			}
			ctx.client.set(`${CH}/send/16/plink`, i(1))
			await pause(200)
			const m = await ctx.startModule()
			await m.press('set-send-panorama', { src: CH, dest: '/bus/16', pan: 40, fadeDuration: 0 })
			await pause(300)
			info(
				ctx,
				`${CH}/send/16/pan`,
				'Set Send Panorama 40 on the linked send',
				describeReply(await ctx.client.get(`${CH}/send/16/pan`)),
				`module log: ${m.problems().join(' / ') || 'clean'}`,
			)
		},
	},
	{
		name: 'Send Pan Link and Pre Always On values',
		tier: 'safe',
		group: 'open-check',
		run: async (ctx) => {
			const m = await ctx.startModule()
			const linkFb = m.host.placeFeedback('send-pan-link', { src: CH, dest: '/mtx/8', link: '2' })
			await m.press('set-send-pan-link', { src: CH, dest: '/mtx/8', link: '2' })
			await pause(300)
			expectValue(
				ctx,
				`${CH}/send/MX8/plink`,
				'Set Send Pan Link: Linked Reversed',
				await ctx.client.get(`${CH}/send/MX8/plink`),
				'2',
			)
			await m.host.until(() => linkFb.value === true, { timeout: 2000 }).catch(() => undefined)
			ctx.record({
				path: 'feedback send-pan-link (2)',
				expected: 'true',
				actual: JSON.stringify(linkFb.value),
				outcome: linkFb.value === true ? 'pass' : 'fail',
			})
			const ponFb = m.host.placeFeedback('send-pre-always-on', { src: CH, dest: '/bus/16', pon: '1' })
			await m.press('set-send-pre-always-on', { src: CH, dest: '/bus/16', pon: '-1' })
			await pause(300)
			expectValue(
				ctx,
				`${CH}/send/16/pon`,
				'Set Send Pre Always On: toggle',
				await ctx.client.get(`${CH}/send/16/pon`),
				'1',
			)
			await m.host.until(() => ponFb.value === true, { timeout: 2000 }).catch(() => undefined)
			ctx.record({
				path: 'feedback send-pre-always-on',
				expected: 'true',
				actual: JSON.stringify(ponFb.value),
				outcome: ponFb.value === true ? 'pass' : 'fail',
			})
			const { reply } = await setAndRead(ctx, `${CH}/send/16/pon`, i(-1))
			info(ctx, `${CH}/send/16/pon`, 'client ,i -1 from 1', describeReply(reply))
			const r2 = await setAndRead(ctx, `${CH}/send/MX8/plink`, i(-1))
			info(ctx, `${CH}/send/MX8/plink`, 'client ,i -1 from 2', describeReply(r2.reply))
			info(
				ctx,
				'module sets',
				'',
				m.sent
					.filter((x) => x.args.length > 0)
					.map((x) => `${x.address} ${x.args.map(argText).join(' ')}`)
					.join('; '),
			)
		},
	},
	{
		name: 'Set Send Pre Always On on a PRE, POST and GRP send',
		tier: 'safe',
		group: 'open-check',
		run: async (ctx) => {
			const m = await ctx.startModule()
			for (const tap of ['PRE', 'POST', 'GRP']) {
				ctx.client.set(`${CH}/send/16/mode`, s(tap))
				await pause(250)
				for (const pon of ['1', '0']) {
					await m.press('set-send-pre-always-on', { src: CH, dest: '/bus/16', pon })
					await pause(300)
					expectValue(
						ctx,
						`${CH}/send/16/pon`,
						`Set Send Pre Always On ${pon} on a ${tap} send`,
						await ctx.client.get(`${CH}/send/16/pon`),
						pon,
					)
				}
			}
			const problems = m.problems()
			ctx.record({
				path: 'module log',
				actual: problems.join(' / ') || 'clean',
				outcome: problems.length === 0 ? 'pass' : 'fail',
			})
		},
	},
	{
		name: 'Node data sets',
		tier: 'safe',
		group: 'open-check',
		run: async (ctx) => {
			const nodeSet = async (node: string, data: string): Promise<string> => {
				// WRP p.21 shows the answer on `<node>*`; firmware 3.1.1 answers on `/*`.
				const reply = await ctx.client
					.request(node, [s(data)], { replyAddress: '/*', retries: 0 })
					.catch(() => undefined)
				return reply ? String(reply.args[0]?.value) : '(no answer)'
			}
			let answer = await nodeSet(`${CH}/eq`, '1g=-3.0,1f=500,')
			expectValue(
				ctx,
				`${CH}/eq/1g`,
				`node set "1g=-3.0,1f=500," answered ${answer}`,
				await ctx.client.get(`${CH}/eq/1g`),
				-3,
			)
			expectValue(ctx, `${CH}/eq/1f`, 'same', await ctx.client.get(`${CH}/eq/1f`), 500, undefined, 5)
			answer = await nodeSet(`${CH}/eq`, '2g=4.0,2q=2.00')
			expectValue(
				ctx,
				`${CH}/eq/2g`,
				`node set without trailing comma answered ${answer}`,
				await ctx.client.get(`${CH}/eq/2g`),
				4,
			)
			answer = await nodeSet(`${CH}/eq`, 'nosuch=1,')
			info(ctx, `${CH}/eq`, 'node set "nosuch=1,"', answer)
			answer = await nodeSet(`${CH}/eq`, '1g=99,')
			info(
				ctx,
				`${CH}/eq`,
				'node set "1g=99," (out of range)',
				`${answer}; 1g reads ${describeReply(await ctx.client.get(`${CH}/eq/1g`))}`,
			)
			ctx.client.set(`${CH}/eq/mdl`, s('PULSAR'))
			await pause(300)
			const pulsar = await ctx.client.node(`${CH}/eq`, '*')
			ctx.client.set(`${CH}/eq/mdl`, s('STD'))
			await pause(300)
			const firstParam = pulsar
				.split(',')
				.map((t) => t.split('='))
				.find(([k, v]) => k && !['on', 'mdl', 'mix'].includes(k) && v && /^-?[\d.]+$/.test(v))
			if (!firstParam) {
				info(ctx, `${CH}/eq`, 'PULSAR dump', pulsar, 'no numeric parameter to try')
				return
			}
			const [key, v] = firstParam
			const target = Number(v) === 0 ? '1' : '0'
			answer = await nodeSet(`${CH}/eq`, `mdl=PULSAR,${key}=${target},`)
			await pause(200)
			const after = await ctx.client.get(`${CH}/eq/${key}`).catch(() => undefined)
			const mdl = await ctx.client.get(`${CH}/eq/mdl`)
			ctx.record({
				path: `${CH}/eq/${key}`,
				expected: `node set "mdl=PULSAR,${key}=${target}," -> mdl PULSAR, ${key} ${target}`,
				actual: `answer ${answer}; mdl ${text(mdl)}; ${key} ${describeReply(after)}`,
				outcome: text(mdl) === 'PULSAR' && Number(text(after)) === Number(target) ? 'pass' : 'fail',
			})
		},
	},
	{
		name: 'Delay ranges per mode and mode change',
		tier: 'safe',
		group: 'open-check',
		run: async (ctx) => {
			for (const mode of ['M', 'FT', 'MS', 'SMP']) {
				ctx.client.set(`${CH}/in/set/dlymode`, s(mode))
				await pause(200)
				const d = describe(await ctx.client.node(`${CH}/in/set`, '#')).get('dly')
				const b = await setAndRead(ctx, '/bus/16/dly/mode', s(mode))
				const bd = describe(await ctx.client.node('/bus/16/dly', '#')).get('dly')
				info(ctx, `${CH}/in/set/dly`, `dlymode ${mode}`, `${d?.range}`, `bus 16 (${text(b.reply)}): ${bd?.range}`)
			}
			ctx.client.set(`${CH}/in/set/dlymode`, s('M'))
			await pause(150)
			ctx.client.set(`${CH}/in/set/dly`, f(100))
			await pause(150)
			for (const mode of ['FT', 'MS', 'SMP', 'M']) {
				const { reply } = await setAndRead(ctx, `${CH}/in/set/dlymode`, s(mode))
				info(
					ctx,
					`${CH}/in/set/dly`,
					`dly 100 m, then mode ${text(reply)}`,
					describeReply(await ctx.client.get(`${CH}/in/set/dly`)),
				)
			}
		},
	},
	{
		name: 'Set Send Tap and the Send Tap feedback',
		tier: 'safe',
		group: 'open-check',
		run: async (ctx) => {
			const m = await ctx.startModule()
			for (const [src, dest, tap, path, want] of [
				[CH, '/bus/16', 'PRE', `${CH}/send/16/mode`, 'PRE'],
				[CH, '/bus/16', 'GRP', `${CH}/send/16/mode`, 'GRP'],
				[CH, '/mtx/8', 'GRP', `${CH}/send/MX8/mode`, 'GRP'],
				[CH, '/mtx/8', 'POST', `${CH}/send/MX8/mode`, 'POST'],
				[CH, '/main/1', 'PRE', `${CH}/main/1/pre`, '1'],
				['/bus/16', '/mtx/8', 'PRE', '/bus/16/send/MX8/pre', '1'],
				['/bus/16', '/main/1', 'PRE', '/bus/16/main/1/pre', '1'],
			] as const) {
				const fb = m.host.placeFeedback('send-tap', { src, dest, tap })
				await m.press('set-send-tap', { src, dest, tap })
				await pause(300)
				expectValue(ctx, path, `Set Send Tap ${src} to ${dest}: ${tap}`, await ctx.client.get(path), want)
				await m.host.until(() => fb.value === true, { timeout: 2000 }).catch(() => undefined)
				ctx.record({
					path: `feedback send-tap ${src} to ${dest} ${tap}`,
					expected: 'true',
					actual: JSON.stringify(fb.value),
					outcome: fb.value === true ? 'pass' : 'fail',
				})
			}
			const problems = m.problems()
			if (problems.length) ctx.record({ path: 'module log', outcome: 'fail', actual: problems.join(' / ') })
		},
	},
	{
		name: 'Input connection number',
		tier: 'safe',
		group: 'open-check',
		run: async (ctx) => {
			for (const arg of [i(24), s('23'), f(7)]) {
				ctx.client.set(`${CH}/in/conn/altgrp`, s('OFF'))
				const { reply } = await setAndRead(ctx, `${CH}/in/conn/altin`, arg)
				info(
					ctx,
					`${CH}/in/conn/altin`,
					`altgrp OFF, ${argText(arg)}`,
					reply ? reply.args.map(argText).join(' ') : '(no answer)',
				)
			}
		},
	},
	{
		name: 'Paths in the schema but not in the module',
		tier: 'safe',
		group: 'open-check',
		run: async (ctx) => {
			const paths = [
				'/aux/1/in/set/dlymode',
				'/aux/1/in/set/dly',
				'/aux/1/in/set/dlyon',
				'/bus/16/$name',
				'/bus/16/$col',
				'/bus/16/$icon',
				'/bus/16/eq/lg',
				'/bus/16/eq/lf',
				'/bus/16/eq/lq',
				'/bus/16/eq/leq',
				'/bus/16/eq/hg',
				'/bus/16/eq/hf',
				'/bus/16/eq/hq',
				'/bus/16/eq/heq',
			]
			for (const path of paths) {
				const reply = await ctx.client.get(path, { retries: 1 }).catch(() => undefined)
				info(ctx, path, 'get', describeReply(reply))
			}
		},
	},
	{
		name: 'Strip Selected',
		tier: 'safe',
		group: 'open-check',
		run: async (ctx) => {
			const m = await ctx.startModule()
			const fb = m.host.placeFeedback('strip-selected', { channel: CH })
			const other = m.host.placeFeedback('strip-selected', { channel: '/mtx/8' })
			await m.press('set-selected', { channel: CH })
			await pause(400)
			const reply = await ctx.client.get('/$ctl/$stat/selidx')
			info(
				ctx,
				'/$ctl/$stat/selidx',
				'Set Selected Channel 40',
				reply.args.map(argText).join(' '),
				`module sent ${m.sent
					.filter((x) => x.address === '/$ctl/$stat/selidx' && x.args.length)
					.map((x) => x.args.map(argText).join(' '))
					.join(', ')}`,
			)
			await m.host.until(() => fb.value === true, { timeout: 2000 }).catch(() => undefined)
			ctx.record({
				path: 'feedback strip-selected Channel 40',
				expected: 'true',
				actual: JSON.stringify(fb.value),
				outcome: fb.value === true ? 'pass' : 'fail',
			})
			await m.press('set-selected', { channel: '/mtx/8' })
			await pause(400)
			const mtx = await ctx.client.get('/$ctl/$stat/selidx')
			info(
				ctx,
				'/$ctl/$stat/selidx',
				'Set Selected Matrix 8',
				mtx.args.map(argText).join(' '),
				`sel_string variable: ${JSON.stringify(m.host.variables.sel_string)}`,
			)
			await m.host.until(() => other.value === true && fb.value === false, { timeout: 2000 }).catch(() => undefined)
			ctx.record({
				path: 'feedback strip-selected Matrix 8 / Channel 40',
				expected: 'true / false',
				actual: `${JSON.stringify(other.value)} / ${JSON.stringify(fb.value)}`,
				outcome: other.value === true && fb.value === false ? 'pass' : 'fail',
			})
		},
	},
	{
		name: 'Changed Since Stored',
		tier: 'safe',
		group: 'open-check',
		run: async (ctx) => {
			const gain = await ctx.client.get(`${CH}/in/set/$g`)
			info(
				ctx,
				`${CH}/in/set/$g`,
				'get (read only)',
				reply2(gain),
				'gain moves in 0.5 dB steps (# lists 98 steps over -3..45.5 dB)',
			)
			const m = await ctx.startModule()
			const changed = m.host.placeFeedback('changed-since-stored', { parameter: 'fader', sel: CH })
			await m.press('store-fader', { sel: CH })
			await pause(300)
			const afterStore = changed.value
			await m.press('set-fader', { sel: CH, level: -11.5, fadeDuration: 0 })
			await pause(400)
			const afterMove = changed.value
			await m.press('restore-fader', { sel: CH, fadeDuration: 0 })
			await pause(400)
			const afterRestore: unknown = changed.value
			ctx.record({
				path: 'feedback changed-since-stored (fader)',
				expected: 'false after Store, true after a 1 dB move, false after Restore',
				actual: `${JSON.stringify(afterStore)}, ${JSON.stringify(afterMove)}, ${JSON.stringify(afterRestore)}`,
				outcome: afterStore === false && afterMove === true && afterRestore === false ? 'pass' : 'fail',
			})
			const gainFb = m.host.placeFeedback('changed-since-stored', { parameter: 'gain', input: CH })
			await m.press('store-gain', { sel: CH })
			await pause(400)
			ctx.record({
				path: 'feedback changed-since-stored (gain)',
				expected: 'false right after Store Gain (no gain change)',
				actual: JSON.stringify(gainFb.value),
				outcome: gainFb.value === false ? 'pass' : 'fail',
			})
		},
	},
	{
		name: 'At unity and At -oo',
		tier: 'safe',
		group: 'open-check',
		run: async (ctx) => {
			const m = await ctx.startModule()
			const unity = m.host.placeFeedback('fader-level', { sel: CH, comparison: 'unity', level: 0 })
			const down = m.host.placeFeedback('fader-level', { sel: CH, comparison: 'down', level: 0 })
			for (const [level, wantUnity, wantDown] of [
				[0, true, false],
				[-0.1, false, false],
				[0.2, false, false],
				[-144, false, true],
				[-90, false, true],
				[-89, false, false],
			] as const) {
				await m.press('set-fader', { sel: CH, level, fadeDuration: 0 })
				await pause(400)
				const reply = await ctx.client.get(`${CH}/fdr`)
				ctx.record({
					path: `${CH}/fdr ${describeReply(reply)}`,
					expected: `Set Level ${level}: unity ${wantUnity}, -oo ${wantDown}`,
					actual: `unity ${JSON.stringify(unity.value)}, -oo ${JSON.stringify(down.value)}`,
					outcome: unity.value === wantUnity && down.value === wantDown ? 'pass' : 'fail',
				})
			}
		},
	},
	{
		name: 'Fade Running',
		tier: 'safe',
		group: 'open-check',
		run: async (ctx) => {
			const m = await ctx.startModule()
			const running = m.host.placeFeedback('fade-running', { target: 'fader', sel: CH })
			const sendRunning = m.host.placeFeedback('fade-running', { target: 'send', src: CH, dest: '/mtx/8' })
			const press = m.press('set-fader', { sel: CH, level: -30, fadeDuration: 1500 })
			const pressSend = m.press('set-send-fader', { src: CH, dest: '/mtx/8', level: -30, fadeDuration: 1500 })
			await pause(700)
			const during = [running.value, sendRunning.value]
			await Promise.all([press, pressSend])
			await pause(1500)
			ctx.record({
				path: 'feedback fade-running (fader, send)',
				expected: 'true during the 1.5 s fades, false after',
				actual: `during ${JSON.stringify(during)}, after ${JSON.stringify([running.value, sendRunning.value])}`,
				outcome:
					during.every((v) => v === true) && running.value === false && sendRunning.value === false ? 'pass' : 'fail',
			})
			expectValue(ctx, `${CH}/fdr`, 'fade to -30', await ctx.client.get(`${CH}/fdr`), -30)
		},
	},
	{
		name: 'Meters',
		tier: 'safe',
		group: 'open-check',
		skip: 'the meters code (#304, branch feat/meters) is not on main, and meters run over the native protocol, not OSC',
		run: async () => {},
	},
	{
		name: 'Request bursts: gets',
		tier: 'safe',
		group: 'open-check',
		run: async (ctx) => {
			const leaves = ctx.snapshot.leaves.map((l) => l.path).filter((p) => p.startsWith(CH))
			for (const size of [100, 250, 500]) {
				const paths = Array.from({ length: size }, (_, n) => leaves[n % leaves.length])
				let answers = 0
				const stop = ctx.client.listen(() => answers++)
				const start = Date.now()
				for (const p of paths) ctx.client.sendRaw(p)
				const sendMs = Date.now() - start
				await pause(2000)
				stop()
				ctx.record({
					path: `${size} gets on Channel 40`,
					expected: `${size} answers`,
					actual: `${answers} answers (sent in ${sendMs} ms)`,
					outcome: answers === size ? 'pass' : 'info',
				})
			}
		},
	},
	{
		name: 'Request bursts: sets',
		tier: 'safe',
		group: 'open-check',
		run: async (ctx) => {
			const sends = [
				...Array.from({ length: 16 }, (_, n) => `${n + 1}`),
				...Array.from({ length: 8 }, (_, n) => `MX${n + 1}`),
			]
			for (const [round, level] of [
				[1, -50],
				[2, -40],
				[3, -30],
			] as const) {
				const paths = sends.flatMap((d) => [`${CH}/send/${d}/lvl`, `${CH}/send/${d}/pan`]).slice(0, 48)
				const start = Date.now()
				for (const p of paths) ctx.client.set(p, f(p.endsWith('lvl') ? level : round * 10))
				const sendMs = Date.now() - start
				await pause(500)
				const replies = await ctx.client.getMany(paths)
				const wrong = paths.filter((p) => {
					const r = replies.get(p)
					const want = p.endsWith('lvl') ? level : round * 10
					return Math.abs((numeric(r) ?? NaN) - want) > 0.1
				})
				ctx.record({
					path: `${paths.length} sets on Channel 40 sends, round ${round}`,
					expected: 'all applied',
					actual: `${paths.length - wrong.length} applied (sent in ${sendMs} ms)`,
					outcome: 'info',
					note: wrong.length
						? `not applied: ${wrong.join(', ')} (read-only pans are expected here when plink is on)`
						: undefined,
				})
			}
		},
	},
	{
		name: 'Startup prefetch with the default chunk and wait',
		tier: 'safe',
		group: 'open-check',
		oscOnly: 'the startup prefetch and its chunk and wait apply to OSC; natively the module reads the whole tree',
		run: async (ctx) => {
			const start = Date.now()
			const m = await ctx.startModule({ prefetchVariablesOnStartup: true })
			const defined = Object.keys(m.host.variableDefinitions).length
			let filled = 0
			for (let n = 0; n < 60; n++) {
				await pause(500)
				const now = Object.values(m.host.variables).filter((v) => v !== undefined).length
				if (now === filled && n > 6) break
				filled = now
			}
			const gets = m.sent.filter((x) => x.args.length === 0).length
			ctx.record({
				path: 'variables with a value after startup',
				expected: `${defined} defined`,
				actual: `${filled} filled, ${gets} gets sent, ${Math.round((Date.now() - start) / 1000)} s`,
				outcome: 'info',
				note: `module log: ${m.problems().slice(0, 5).join(' / ') || 'clean'}`,
			})
		},
	},
]

function reply2(reply: Reply): string {
	return reply.args.map(argText).join(' ')
}

registerCases(cases)
