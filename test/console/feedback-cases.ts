import { InstanceStatus, type CompanionOptionValues } from '@companion-module/base'
import { DELAY_TIME_RANGES } from '../../src/handlers/tap-tempo.ts'
import {
	feedbackChoices,
	received,
	type Change,
	type ChangeSourceKind,
	type Check,
	type Env,
	type FeedbackCase,
	type FeedbackStep,
	type State,
} from './feedback-run.ts'

const CH = '/ch/40'
const BUS = '/bus/16'
const MTX = '/mtx/8'
const DCA = '/dca/16'
const SEND = `${CH}/send/16`
const TAP_FX = 4
const LIB = '/$ctl/lib'
const MGRP_TAG = '#M1'
const DOWN = -140

// Another OSC client's set reaches the Subscription holder only as the path's $-twin, if at all; most paths have none.
const UNHEARD_FROM_OSC: ChangeSourceKind[] = ['osc-client']

const row = (feedback: string, variant = ''): string => `${feedback} | ${variant}`
const fb = (id: string, options: CompanionOptionValues): { id: string; options: CompanionOptionValues } => ({
	id,
	options,
})
const isOn = (path: string): ((env: Env) => boolean | undefined) => received(path, (r) => r.num !== 0)
const atOrAbove = (path: string, db: number): ((env: Env) => boolean | undefined) =>
	received(path, (r) => r.num >= db - 0.05)
const isDown = (path: string): ((env: Env) => boolean | undefined) =>
	received(path, (r) => r.text === '-oo' || r.num <= DOWN)
const levelVariable = (name: string, test: (db: number) => boolean, describe: string): Check => ({
	variable: name,
	want: (v) => test(v === '-oo' ? -144 : Number(v)),
	describe,
})
const toggled = (
	path: string,
	on: string,
	off: string,
	checks: FeedbackStep['checks'],
	extra: Partial<FeedbackStep> = {},
) =>
	({
		do: on,
		undo: `${off}.`,
		observe: isOn(path),
		ready: { when: (s) => s === false, prompt: `${off} first.` },
		checks,
		change: { ready: [[path, '0']], do: [[path, '1']], undo: [[path, '0']] },
		...extra,
	}) satisfies FeedbackStep

function muteStep(strip: string, label: string, variable: string, extra: Check[] = []): FeedbackStep {
	return toggled(`${strip}/mute`, `Mute ${label} on the console.`, `Unmute ${label}`, (s) => [
		{ feedback: 'muted', want: s },
		{ feedback: 'unmuted', want: !s },
		{ variable, want: s ? 1 : 0 },
		...extra,
	])
}

const muteFeedbacks = (strip: string) => async () => ({
	muted: fb('mute', { sel: strip, mute: '1' }),
	unmuted: fb('mute', { sel: strip, mute: '0' }),
})

/** Channel 40's own mute, as the module received it: the feedback without groups must follow only that. */
const ownMute = (env: Env): boolean => (env.reading(`${CH}/mute`)?.num ?? 0) !== 0

function threshold(
	path: string,
	label: string,
	db: number,
	checks: FeedbackStep['checks'],
	start: number,
): FeedbackStep {
	return {
		do: `Move ${label} to ${db} dB or above.`,
		undo: `Move ${label} back below ${db} dB.`,
		observe: atOrAbove(path, db),
		ready: { when: (s) => s === false, prompt: `Move ${label} below ${db} dB first` },
		checks,
		change: { ready: [[path, start]], do: [[path, db + 2]], undo: [[path, start]] },
	}
}

const nowSet = (s: State, on: string, off: string): string => (s ? on : off)

const withTag = (tags: string, tag: string): string =>
	tags.split(',').includes(tag) ? tags : [...tags.split(',').filter(Boolean), tag].join(',')

export function feedbackCases(): FeedbackCase[] {
	let startScene: string | undefined
	let phantom = ''
	return [
		{
			name: 'Strip Selected: select Channel 40',
			unheardFrom: UNHEARD_FROM_OSC,
			rows: [row('Strip Selected')],
			feedbacks: async () => ({ ch40: fb('strip-selected', { channel: CH }) }),
			steps: [
				{
					do: 'Select Channel 40 on the console.',
					undo: 'Select another strip.',
					observe: received('/$ctl/$stat/selidx', (r) => r.num),
					ready: {
						when: (_s, env) => env.feedback('ch40') === false,
						prompt: 'Select a strip other than Channel 40 first.',
					},
					checks: (_s, _env, phase) => [
						{ feedback: 'ch40', want: phase === 'do' },
						{
							variable: 'sel_string',
							want: (v) => (v === CH) === (phase === 'do'),
							describe: nowSet(phase === 'do', CH, `not ${CH}`),
						},
					],
					undone: (s, _start, done) => s !== done,
					change: {
						ready: [['/$ctl/$stat/selidx', '1']],
						do: [['/$ctl/$stat/selidx', '40']],
						undo: [['/$ctl/$stat/selidx', '1']],
					},
				},
			],
		},
		{
			name: 'SOF Active: Sends on Fader for Channel 40',
			unheardFrom: UNHEARD_FROM_OSC,
			rows: [row('SOF Active')],
			sandbox: ['/$ctl/$stat/sof'],
			feedbacks: async () => ({ ch40: fb('sof-active', { channel: CH }) }),
			steps: [
				{
					do: 'Turn Sends on Fader on for Channel 40.',
					undo: 'Turn Sends on Fader off.',
					observe: received('/$ctl/$stat/sof', (r) => r.num),
					ready: { when: (_s, env) => env.feedback('ch40') === false, prompt: 'Turn Sends on Fader off first.' },
					checks: (_s, _env, phase) => [
						{ feedback: 'ch40', want: phase === 'do' },
						{
							variable: 'sof_mode_string',
							want: (v) => (v === CH) === (phase === 'do'),
							describe: nowSet(phase === 'do', CH, `not ${CH}`),
						},
					],
					undone: (s, _start, done) => s !== done,
					change: {
						ready: [['/$ctl/$stat/sof', '0']],
						do: [['/$ctl/$stat/sof', '40']],
						undo: [['/$ctl/$stat/sof', '0']],
					},
				},
			],
		},
		{
			name: 'Fader Level, Changed Since Stored, OSC Value: Channel 40 fader',
			rows: [
				row('Fader Level', 'Strip'),
				row('Fader Level', 'At unity, at -oo'),
				row('Changed Since Stored', 'Fader'),
				row('OSC Value Matches', 'Number'),
				row('OSC Value'),
			],
			feedbacks: async () => ({
				above: fb('fader-level', { sel: CH, comparison: 'ge', level: 0 }),
				below: fb('fader-level', { sel: CH, comparison: 'lt', level: 0 }),
				unity: fb('fader-level', { sel: CH, comparison: 'unity', level: 0 }),
				changed: fb('changed-since-stored', { parameter: 'fader', sel: CH }),
				matches: fb('osc-value-matches', { path: `${CH}/fdr`, comparison: 'ge', value: '0' }),
				value: fb('osc-value', { path: `${CH}/fdr` }),
			}),
			steps: [
				{
					...threshold(
						`${CH}/fdr`,
						"Channel 40's fader",
						0,
						(s, env, phase) => [
							{ feedback: 'above', want: s, row: row('Fader Level', 'Strip') },
							{ feedback: 'below', want: !s, row: row('Fader Level', 'Strip') },
							levelVariable('ch40_level', (db) => db >= -0.05 === s, nowSet(s, '0 dB or above', 'below 0 dB')),
							{ feedback: 'matches', want: s, row: row('OSC Value Matches', 'Number') },
							{
								label: 'feedback osc-value {"path":"/ch/40/fdr"}',
								expected: 'the received level',
								actual: () => JSON.stringify(env.feedback('value')),
								ok: () => {
									const level = env.reading(`${CH}/fdr`)?.num ?? Number.NaN
									const value = Number(env.feedback('value'))
									return Math.abs(value - level) <= 0.05 || (level <= DOWN && value <= DOWN)
								},
								row: row('OSC Value'),
							},
							...(phase === 'do'
								? [{ feedback: 'changed', want: true, row: row('Changed Since Stored', 'Fader') }]
								: []),
						],
						-10,
					),
					before: [{ action: 'store-fader', options: { sel: CH } }],
				},
				{
					do: "Set Channel 40's fader to exactly 0.0 dB.",
					undo: "Move Channel 40's fader away from 0 dB.",
					observe: received(`${CH}/fdr`, (r) => Math.abs(r.num) <= 0.05),
					ready: { when: (s) => s === false, prompt: "Move Channel 40's fader away from 0 dB first" },
					checks: (s) => [
						{ feedback: 'unity', want: s, row: row('Fader Level', 'At unity, at -oo') },
						levelVariable('ch40_level', (db) => Math.abs(db) <= 0.05 === s, nowSet(s, '0 dB', 'not 0 dB')),
					],
					change: { ready: [[`${CH}/fdr`, -10]], do: [[`${CH}/fdr`, 0]], undo: [[`${CH}/fdr`, -10]] },
				},
			],
		},
		{
			name: 'Solo: Channel 40',
			unheardFrom: UNHEARD_FROM_OSC,
			rows: [row('Solo')],
			sandbox: [`${CH}/$solo`],
			feedbacks: async () => ({ on: fb('solo', { sel: CH, solo: '1' }) }),
			steps: [toggled(`${CH}/$solo`, 'Solo Channel 40.', 'Unsolo Channel 40', (s) => [{ feedback: 'on', want: s }])],
		},
		...(['pre', 'post'] as const).map((insert): FeedbackCase => ({
			name: `Insert On: Channel 40 ${insert} insert`,
			unheardFrom: UNHEARD_FROM_OSC,
			rows: [row('Insert On', `${insert === 'pre' ? 'Pre' : 'Post'} insert`)],
			setup: async (env): Promise<Change[]> =>
				(await env.read(`${CH}/${insert}ins/ins`)) === 'NONE' ? [[`${CH}/${insert}ins/ins`, `FX${TAP_FX}`]] : [],
			feedbacks: async () => ({ on: fb('insert-on', { sel: CH, insert, on: '1' }) }),
			steps: [
				toggled(
					`${CH}/${insert}ins/on`,
					`Switch Channel 40's ${insert} insert on.`,
					`Switch Channel 40's ${insert} insert off`,
					(s) => [{ feedback: 'on', want: s }],
				),
			],
		})),
		{
			name: 'Processing On: phantom power on the source of Channel 40',
			unheardFrom: UNHEARD_FROM_OSC,
			rows: [],
			precondition: async (env) => {
				const [grp, input] = await Promise.all([env.read(`${CH}/in/conn/grp`), env.read(`${CH}/in/conn/in`)])
				if (!grp || grp === 'OFF' || !input) return 'Channel 40 has no input source'
				phantom = `/io/in/${grp}/${input}/vph`
				await env.widen([phantom])
				return undefined
			},
			feedbacks: async () => ({ on: fb('processing-on', { sel: CH, process: 'phantom' }) }),
			steps: [
				{
					...toggled(
						`${CH}/in/set/$vph`,
						"Switch 48 V phantom power on for Channel 40's input source.",
						'Switch the phantom power off',
						(s) => [
							{ feedback: 'on', want: s },
							{ variable: 'ch40_phantom', want: s ? 1 : 0 },
						],
					),
					change: {
						ready: () => [[phantom, '0']],
						do: () => [[phantom, '1']],
						undo: () => [[phantom, '0']],
					},
				},
			],
		},
		{
			name: 'Main Assign: Channel 40 to Main 1 (#338)',
			unheardFrom: UNHEARD_FROM_OSC,
			rows: [],
			feedbacks: async () => ({ assigned: fb('main-assign', { sel: CH, main: '/main/1' }) }),
			steps: [
				{
					do: 'Unassign Channel 40 from Main 1.',
					undo: 'Assign Channel 40 to Main 1 again.',
					observe: isOn(`${CH}/main/1/on`),
					ready: { when: (s) => s === true, prompt: 'Assign Channel 40 to Main 1 first.' },
					checks: (s) => [{ feedback: 'assigned', want: s }],
					change: {
						ready: [[`${CH}/main/1/on`, '1']],
						do: [[`${CH}/main/1/on`, '0']],
						undo: [[`${CH}/main/1/on`, '1']],
					},
				},
			],
		},
		{
			name: 'Strip Audible: Channel 40 on Main 1',
			unheardFrom: UNHEARD_FROM_OSC,
			rows: [row('Fader Level', 'At unity, at -oo')],
			setup: async (env): Promise<Change[]> => {
				const [fader, dca] = await Promise.all([env.read(`${CH}/fdr`), env.read(`${DCA}/fdr`)])
				return [
					[`${CH}/main/1/on`, '1'],
					[`${CH}/mute`, '0'],
					[`${DCA}/mute`, '0'],
					...(fader === '-oo' ? [[`${CH}/fdr`, -30] satisfies Change] : []),
					...(dca === '-oo' ? [[`${DCA}/fdr`, -30] satisfies Change] : []),
				]
			},
			feedbacks: async () => ({
				audible: fb('strip-audible', { sel: CH, main: '/main/1' }),
				down: fb('fader-level', { sel: CH, comparison: 'down', level: 0 }),
				dcaDown: fb('fader-level', { sel: DCA, comparison: 'down', level: 0 }),
			}),
			steps: [
				{
					...toggled(`${CH}/mute`, 'Mute Channel 40.', 'Unmute Channel 40', (s) => [{ feedback: 'audible', want: !s }]),
					ready: undefined,
					rows: [],
					change: { do: [[`${CH}/mute`, '1']], undo: [[`${CH}/mute`, '0']] },
				},
				{
					do: "Pull Channel 40's fader down to -oo.",
					undo: "Push Channel 40's fader back up.",
					observe: isDown(`${CH}/fdr`),
					rows: [],
					checks: (s) => [
						{ feedback: 'audible', want: !s },
						{ feedback: 'down', want: s, row: row('Fader Level', 'At unity, at -oo') },
						levelVariable('ch40_level', (db) => db <= DOWN === s, nowSet(s, '-oo', 'above -oo')),
					],
					change: { do: [[`${CH}/fdr`, -144]], undo: [[`${CH}/fdr`, -10]] },
				},
				{
					do: "Pull DCA 16's fader down to -oo (Channel 40 is a member).",
					undo: "Push DCA 16's fader back up.",
					observe: isDown(`${DCA}/fdr`),
					rows: [],
					checks: (s) => [
						{ feedback: 'audible', want: !s },
						{ feedback: 'dcaDown', want: s },
						levelVariable('dca16_level', (db) => db <= DOWN === s, nowSet(s, '-oo', 'above -oo')),
					],
					change: { do: [[`${DCA}/fdr`, -144]], undo: [[`${DCA}/fdr`, 0]] },
					// The Emulator keeps no DCA membership, so the member's $fdr moves by hand.
					emulate: { do: [[`${CH}/$fdr`, '-oo']], undo: [[`${CH}/$fdr`, '-10']] },
				},
			],
			emulatorStart: [
				[`${CH}/fdr`, '-10'],
				[`${CH}/main/1/on`, '1'],
			],
		},
		{
			name: 'Send Level, Tap, Pan Link, Pre Always On: Channel 40 to Bus 16',
			unheardFrom: UNHEARD_FROM_OSC,
			rows: [row('Send Level'), row('Send Tap'), row('Send Pan Link'), row('Send Pre Always On')],
			feedbacks: async () => ({
				above: fb('send-level', { src: CH, dest: BUS, comparison: 'ge', level: 0 }),
				...Object.fromEntries(['PRE', 'POST', 'GRP'].map((tap) => [tap, fb('send-tap', { src: CH, dest: BUS, tap })])),
				...Object.fromEntries(
					['0', '1', '2'].map((link) => [`link${link}`, fb('send-pan-link', { src: CH, dest: BUS, link })]),
				),
				pon: fb('send-pre-always-on', { src: CH, dest: BUS, pon: '1' }),
			}),
			steps: [
				{
					...threshold(
						`${SEND}/lvl`,
						"Channel 40's send level to Bus 16",
						0,
						(s) => [
							{ feedback: 'above', want: s },
							levelVariable('ch40_bus16_level', (db) => db >= -0.05 === s, nowSet(s, '0 dB or above', 'below 0 dB')),
						],
						-10,
					),
					rows: [row('Send Level')],
				},
				{
					do: "Change the tap of Channel 40's send to Bus 16 (Pre, Post or Group).",
					undo: (start) => `Set the tap back to ${String(start)}.`,
					observe: received(`${SEND}/mode`, (r) => r.text),
					checks: (s) => ['PRE', 'POST', 'GRP'].map((tap) => ({ feedback: tap, want: s === tap })),
					change: {
						do: (start) => [[`${SEND}/mode`, start === 'GRP' ? 'PRE' : 'GRP']],
						undo: (start) => [[`${SEND}/mode`, String(start)]],
					},
					rows: [row('Send Tap')],
				},
				{
					do: "Change the pan link of Channel 40's send to Bus 16.",
					undo: (start) =>
						`Set the pan link back to ${['off', 'linked', 'linked reversed'][Number(start)] ?? String(start)}.`,
					observe: received(`${SEND}/plink`, (r) => r.num),
					checks: (s) => [
						...[0, 1, 2].map((link) => ({ feedback: `link${link}`, want: s === link })),
						{ variable: 'ch40_bus16_pan_link', want: Number(s) },
					],
					change: {
						do: (start) => [[`${SEND}/plink`, start === 1 ? '0' : '1']],
						undo: (start) => [[`${SEND}/plink`, String(start)]],
					},
					rows: [row('Send Pan Link')],
				},
				{
					...toggled(`${SEND}/pon`, "Switch Pre Always On of Channel 40's send to Bus 16 on.", 'Switch it off', (s) => [
						{ feedback: 'pon', want: s },
						{ variable: 'ch40_bus16_pre_always_on', want: s ? 1 : 0 },
					]),
					rows: [row('Send Pre Always On')],
				},
			],
			emulatorStart: [[`${SEND}/mode`, 'POST']],
		},
		{
			name: 'Mute: change made by another OSC client',
			rows: [row('Mute', 'Change made by another OSC client')],
			feedbacks: async () => ({
				muted: fb('mute', { sel: CH, mute: '1' }),
				included: fb('mute', { sel: CH, mute: '1', include_dca_mgrp: true }),
			}),
			steps: [
				{
					do: 'The runner mutes Channel 40 from its own OSC client.',
					undo: 'The runner unmutes Channel 40.',
					observe: isOn(`${CH}/$mute`),
					ready: { when: (s) => s === false, prompt: 'Unmute Channel 40 first.' },
					checks: (s) => [
						{ feedback: 'muted', want: s },
						{ feedback: 'included', want: s },
						{ variable: 'ch40_mute', want: s ? 1 : 0 },
					],
					change: { ready: [[`${CH}/mute`, '0']], do: [[`${CH}/mute`, '1']], undo: [[`${CH}/mute`, '0']] },
				},
			],
		},
		{
			name: 'Mute: Bus 16',
			rows: [row('Mute', 'Bus, matrix, DCA')],
			feedbacks: muteFeedbacks(BUS),
			steps: [muteStep(BUS, 'Bus 16', 'bus16_mute')],
		},
		{
			name: 'Mute: Matrix 8',
			rows: [row('Mute', 'Bus, matrix, DCA')],
			feedbacks: muteFeedbacks(MTX),
			steps: [muteStep(MTX, 'Matrix 8', 'mtx8_mute')],
		},
		{
			name: 'Fader Level: Matrix 8 direct input',
			unheardFrom: UNHEARD_FROM_OSC,
			rows: [row('Fader Level', 'Matrix direct input')],
			feedbacks: async () => ({
				above: fb('fader-level', { sel: `${MTX}/dir`, comparison: 'ge', level: -10 }),
				below: fb('fader-level', { sel: `${MTX}/dir`, comparison: 'lt', level: -10 }),
			}),
			steps: [
				threshold(
					`${MTX}/dir/lvl`,
					"Matrix 8's direct input level",
					-10,
					(s) => [
						{ feedback: 'above', want: s },
						{ feedback: 'below', want: !s },
					],
					-20,
				),
			],
		},
		{
			name: 'Mute: DCA 16, with and without DCA and mute group mutes on Channel 40',
			unheardFrom: UNHEARD_FROM_OSC,
			rows: [row('Mute', 'Bus, matrix, DCA'), row('Mute', 'Include DCA and mute group mutes')],
			feedbacks: async () => ({
				...(await muteFeedbacks(DCA)()),
				included: fb('mute', { sel: CH, mute: '1', include_dca_mgrp: true }),
				own: fb('mute', { sel: CH, mute: '1' }),
			}),
			steps: [
				{
					...muteStep(DCA, 'DCA 16 (Channel 40 is a member)', 'dca16_mute'),
					checks: (s, env) => [
						{ feedback: 'muted', want: s, row: row('Mute', 'Bus, matrix, DCA') },
						{ feedback: 'unmuted', want: !s, row: row('Mute', 'Bus, matrix, DCA') },
						{ variable: 'dca16_mute', want: s ? 1 : 0, row: row('Mute', 'Bus, matrix, DCA') },
						{ feedback: 'included', want: s || ownMute(env), row: row('Mute', 'Include DCA and mute group mutes') },
						{ feedback: 'own', want: ownMute(env), row: row('Mute', 'Include DCA and mute group mutes') },
					],
					// The Emulator keeps no DCA membership, so the member's $mute moves by hand.
					emulate: { do: [[`${CH}/$mute`, '2']], undo: [[`${CH}/$mute`, '0']] },
				},
			],
		},
		{
			name: 'Mute: Mute Group 1, with and without DCA and mute group mutes on Channel 40',
			unheardFrom: UNHEARD_FROM_OSC,
			rows: [row('Mute', 'Include DCA and mute group mutes')],
			sandbox: ['/mgrp/1/mute'],
			setup: async (env): Promise<Change[]> => [
				[`${CH}/tags`, withTag((await env.read(`${CH}/tags`)) ?? '', MGRP_TAG)],
			],
			feedbacks: async () => ({
				...(await muteFeedbacks('/mgrp/1')()),
				included: fb('mute', { sel: CH, mute: '1', include_dca_mgrp: true }),
				own: fb('mute', { sel: CH, mute: '1' }),
			}),
			steps: [
				{
					...toggled('/mgrp/1/mute', 'Mute Mute Group 1 (Channel 40 is a member).', 'Unmute Mute Group 1', (s, env) => [
						{ feedback: 'muted', want: s },
						{ feedback: 'unmuted', want: !s },
						{ variable: 'mgrp1_mute', want: s ? 1 : 0 },
						{ feedback: 'included', want: s || ownMute(env) },
						{ feedback: 'own', want: ownMute(env) },
					]),
					// The Emulator keeps no mute group membership, so the member's $mute moves by hand.
					emulate: { do: [[`${CH}/$mute`, '2']], undo: [[`${CH}/$mute`, '0']] },
				},
			],
		},
		{
			name: 'Fader Level: Monitor 1 level',
			rows: [row('Fader Level', 'Monitor')],
			feedbacks: async () => ({ above: fb('fader-level', { sel: '/cfg/mon/1', comparison: 'ge', level: -10 }) }),
			steps: [
				{
					// The Compact answers no get on /cfg/mon/1/lvl, so only its pushed events tell the level.
					do: "Turn Monitor 1's level across -10 dB.",
					undo: "Turn Monitor 1's level back across -10 dB, to where it was.",
					observe: atOrAbove('/cfg/mon/1/lvl', -10),
					eventOnly: true,
					checks: (s) => [{ feedback: 'above', want: s }],
				},
			],
		},
		{
			name: 'Solo Dim, Solo Mono, Solo LR Swap',
			unheardFrom: UNHEARD_FROM_OSC,
			rows: [row('Solo Dim'), row('Solo Mono'), row('Solo LR Swap')],
			sandbox: ['/cfg/solo/$dim', '/cfg/solo/$mono', '/cfg/solo/$flip'],
			feedbacks: async () => ({
				dim: fb('solo-dim', { dim: '1' }),
				mono: fb('solo-mono', { mono: '1' }),
				swap: fb('solo-lr-swap', { swap: '1' }),
			}),
			steps: [
				{
					...toggled('/cfg/solo/$dim', 'Switch Solo Dim on.', 'Switch Solo Dim off', (s) => [
						{ feedback: 'dim', want: s },
					]),
					rows: [row('Solo Dim')],
				},
				{
					...toggled('/cfg/solo/$mono', 'Switch Solo Mono on.', 'Switch Solo Mono off', (s) => [
						{ feedback: 'mono', want: s },
					]),
					rows: [row('Solo Mono')],
				},
				{
					...toggled('/cfg/solo/$flip', 'Switch Solo LR Swap on.', 'Switch Solo LR Swap off', (s) => [
						{ feedback: 'swap', want: s },
					]),
					rows: [row('Solo LR Swap')],
				},
			],
		},
		{
			name: 'Talkback A: on, and assigned to Bus 16',
			unheardFrom: UNHEARD_FROM_OSC,
			rows: [row('Talkback'), row('Talkback Assign', 'Bus')],
			sandbox: ['/cfg/talk/A/$on', '/cfg/talk/A/B16'],
			feedbacks: async () => ({
				on: fb('talkback', { tb: 'A', on: '1' }),
				assigned: fb('talkback-assign', { tb: 'A', dest: BUS, assign: '1' }),
			}),
			steps: [
				{
					...toggled(
						'/cfg/talk/A/$on',
						'Press Talkback A and keep it on until the next prompt.',
						'Release Talkback A',
						(s) => [{ feedback: 'on', want: s }],
					),
					rows: [row('Talkback')],
				},
				{
					...toggled('/cfg/talk/A/B16', 'Assign Talkback A to Bus 16.', 'Unassign Talkback A from Bus 16', (s) => [
						{ feedback: 'assigned', want: s },
						{ variable: 'talkback_a_bus16_assign', want: s ? 1 : 0 },
					]),
					rows: [row('Talkback Assign', 'Bus')],
				},
			],
		},
		{
			name: 'Global Main/Alt',
			unheardFrom: UNHEARD_FROM_OSC,
			rows: [row('Global Main/Alt')],
			sandbox: ['/io/altsw'],
			feedbacks: async () => ({ alt: fb('main-alt-switch', { sel: '1' }), main: fb('main-alt-switch', { sel: '0' }) }),
			steps: [
				toggled('/io/altsw', 'Switch Global Main/Alt to Alt.', 'Switch Global Main/Alt back to Main', (s) => [
					{ feedback: 'alt', want: s },
					{ feedback: 'main', want: !s },
					{ variable: 'main_alt_status', want: s ? 'Alt' : 'Main' },
				]),
			],
		},
		{
			name: 'GPIO State: GPIO 1',
			rows: [row('GPIO State')],
			feedbacks: async () => ({ on: fb('gpio-state', { sel: '1', state: '1' }) }),
			steps: [
				toggled(
					'/$ctl/gpio/1/$state',
					'Close the contact wired to GPIO 1 and keep it closed. Skip this case if nothing is wired.',
					'Open the contact on GPIO 1',
					(s) => [
						{ feedback: 'on', want: s },
						{ variable: 'gpio1', want: s ? 1 : 0 },
					],
					{
						change: undefined,
						emulate: {
							ready: [['/$ctl/gpio/1/$state', '0']],
							do: [['/$ctl/gpio/1/$state', '1']],
							undo: [['/$ctl/gpio/1/$state', '0']],
						},
					},
				),
			],
		},
		{
			name: `FX Tempo: FX ${TAP_FX}`,
			unheardFrom: UNHEARD_FROM_OSC,
			rows: [row('FX Tempo')],
			// A beat shorter than the feedback's shortest blink would stay on, so the time starts at 500 ms.
			setup: async (env): Promise<Change[]> => {
				const model = await env.read(`/fx/${TAP_FX}/mdl`)
				return [
					...(model && DELAY_TIME_RANGES.has(model) ? [] : [[`/fx/${TAP_FX}/mdl`, 'ST-DL'] satisfies Change]),
					[`/fx/${TAP_FX}/time`, 500],
				]
			},
			feedbacks: async () => ({ tempo: fb('fx-tempo', { fx: String(TAP_FX) }) }),
			steps: [
				{
					do: `Tap FX ${TAP_FX}'s tempo or change its time.`,
					undo: (start) => `Set FX ${TAP_FX}'s time back to ${String(start)} ms.`,
					observe: received(`/fx/${TAP_FX}/time`, (r) => r.num),
					undone: (s, _start, done) => s !== done,
					checks: () => [{ flashes: 'tempo', timePath: `/fx/${TAP_FX}/time` }],
					change: {
						do: (start) => [[`/fx/${TAP_FX}/time`, start === 400 ? 500 : 400]],
						undo: (start) => [[`/fx/${TAP_FX}/time`, Number(start)]],
					},
				},
			],
			emulatorStart: [
				[`/fx/${TAP_FX}/mdl`, 'ST-DL'],
				[`/fx/${TAP_FX}/time`, '500'],
			],
		},
		...(
			[
				[
					'USB Player State',
					'player-state',
					'/play/$actstate',
					'PLAY',
					'usb_play_state',
					'Start the USB player.',
					'Stop the USB player',
				],
				[
					'USB Recorder State',
					'recorder-state',
					'/rec/$actstate',
					'REC',
					'usb_record_state',
					'Start the USB recorder.',
					'Stop the USB recorder',
				],
			] as const
		).map(([feedback, id, path, running, variable, start, stop]): FeedbackCase => {
			const node = path.slice(0, path.indexOf('/$'))
			const action = `${node}/$action`
			return {
				name: feedback,
				rows: [row(feedback)],
				commands: [action],
				precondition: async (env) => {
					if ((await env.read('/$stat/usbvolname')) === 'NO DRIVE') return 'no USB drive in the console'
					const state = await env.read(path)
					return state === 'STOP' ? undefined : `the ${node.slice(1)} state is ${state}, and the case would end it`
				},
				cleanup: [[action, 'STOP']],
				feedbacks: async () => ({ running: fb(id, { state: running }), stopped: fb(id, { state: 'STOP' }) }),
				steps: [
					{
						do: start,
						undo: `${stop}.`,
						observe: received(path, (r) => r.text === running),
						checks: async (s, env, phase) => [
							{ feedback: 'running', want: s },
							{ feedback: 'stopped', want: !s },
							{ variable, want: s ? running : 'STOP' },
							...(running === 'REC' && phase === 'undo'
								? [
										{
											info: 'recording left on the USB drive',
											value: (await env.read(`${node}/$actfile`)) ?? '(no name)',
										},
									]
								: []),
						],
						change: { do: [[action, running]], undo: [[action, 'STOP']] },
						// The Emulator has no transport, so the state follows by hand.
						emulate: { do: [[path, running]], undo: [[path, 'STOP']] },
					},
				],
				emulatorStart: [
					['/$stat/usbvolname', 'STICK'],
					[path, 'STOP'],
				],
			}
		}),
		{
			name: 'Active Scene: recall another scene and back',
			rows: [row('Active Scene')],
			tier: 'scene',
			sandbox: [`${LIB}/$actionidx`],
			commands: [`${LIB}/$action`],
			precondition: async (env) =>
				(await env.read(`${LIB}/$actidx`)) === '0' ? 'no show is open, or no scene of it is loaded' : undefined,
			feedbacks: async (env) => {
				const scenes = await env.choices('active-scene', 'scene')
				return Object.fromEntries(scenes.map((s) => [`scene:${s.id}`, fb('active-scene', { scene: s.id })]))
			},
			checks: (env) => {
				const on = (): string[] => activeScenes(env)
				return [
					{
						label: 'Active Scene feedbacks on at the start',
						expected: 'exactly one',
						actual: () => {
							startScene = on().length === 1 ? on()[0] : undefined
							return on().join(', ') || 'none'
						},
						ok: () => on().length === 1,
					},
				]
			},
			steps: [
				{
					do: 'Recall a different scene.',
					undo: 'Recall the scene you started from.',
					observe: received(`${LIB}/$actidx`, (r) => r.num),
					change: {
						do: (start) => [
							[`${LIB}/$actionidx`, String(start === 1 ? 2 : 1)],
							[`${LIB}/$action`, 'GO'],
						],
						undo: (start) => [
							[`${LIB}/$actionidx`, String(start)],
							[`${LIB}/$action`, 'GO'],
						],
					},
					checks: (_s, env, phase) => [
						{
							label: 'Active Scene feedbacks on',
							expected: phase === 'do' ? `one other than ${startScene}` : String(startScene),
							actual: () => activeScenes(env).join(', ') || 'none',
							ok: () => {
								const on = activeScenes(env)
								return on.length === 1 && (on[0] === startScene) === (phase === 'undo')
							},
						},
					],
				},
			],
		},
		{
			name: 'AES Status: as the console reports it',
			rows: [],
			feedbacks: async (env) => {
				const entries = []
				for (const aes of ['A', 'B', 'C']) {
					entries.push([aes, fb('aes-status', { aes, status: (await env.read(`/$stat/${aes}/stat`)) ?? '' })] as const)
				}
				return Object.fromEntries(entries)
			},
			checks: (env) =>
				['A', 'B', 'C'].flatMap((aes): Check[] => [
					{ feedback: aes, want: true },
					{
						info: `AES50 ${aes}: compare with the console's status page`,
						value: env.reading(`/$stat/${aes}/stat`)?.text ?? '(no value)',
					},
				]),
			steps: [],
		},
		{
			name: 'Connection State: network cable out and back in',
			rows: [],
			feedbacks: async () => ({
				connected: fb('connection-state', { state: 'connected' }),
				connecting: fb('connection-state', { state: 'connecting' }),
			}),
			steps: [
				{
					do: "Pull the console's network cable and wait for the next prompt.",
					undo: 'Plug the network cable back in.',
					observe: (env) => env.module.host.status.status === InstanceStatus.Ok,
					expectedLog: /^warn: No answer from console at /,
					checks: (s, env) => [
						{ feedback: 'connected', want: s },
						{ feedback: 'connecting', want: !s },
						...(s ? [{ info: 'console identity', value: env.reading('/*')?.text ?? '(none received)' }] : []),
					],
					emulate: { do: [{ silence: true }], undo: [{ silence: false }] },
				},
			],
		},
	]
}

function activeScenes(env: Env): string[] {
	return sceneKeys(env)
		.filter((k) => env.feedback(k) === true)
		.map((k) => k.slice('scene:'.length))
}

function sceneKeys(env: Env): string[] {
	return feedbackChoices(env.module, 'active-scene', 'scene').map((c) => `scene:${String(c.id)}`)
}
