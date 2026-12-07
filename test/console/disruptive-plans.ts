import type { CompanionOptionValues } from '@companion-module/base'
import type { ActionPlan, FeedbackCheck } from './action-cases.ts'
import type { CaseContext, Expectation } from './harness.ts'
import { text } from './wing-client.ts'

const CH = '/ch/40'

export const NEVER_SKIP = 'never tier: not restorable or replaces the console state, so no run sends it'

const STRIPS = [
	...Array.from({ length: 40 }, (_, n) => `/ch/${n + 1}`),
	...Array.from({ length: 8 }, (_, n) => `/aux/${n + 1}`),
	...Array.from({ length: 16 }, (_, n) => `/bus/${n + 1}`),
	...Array.from({ length: 8 }, (_, n) => `/mtx/${n + 1}`),
	...Array.from({ length: 4 }, (_, n) => `/main/${n + 1}`),
]
const SOLOS = STRIPS.map((s) => `${s}/$solo`)
const LIGHTS = [
	'btns',
	'leds',
	'meters',
	'rgbleds',
	'chlcds',
	'chlcdctr',
	'chedit',
	'main',
	'glow',
	'patch',
	'lamp',
].map((l) => `/$ctl/cfg/lights/${l}`)
const WLIVE = '/cards/wlive'
const SOF = '/$ctl/$stat/sof'
const TAP_FX = 4

const set = (
	action: string,
	options: CompanionOptionValues,
	expect: Expectation[],
	feedback?: FeedbackCheck,
	sandbox: string[] = expect.map((e) => e.path),
): ActionPlan => ({
	steps: () => [{ action, options }],
	expect: () => expect,
	feedback: feedback && (() => feedback),
	sandbox,
})

const needs = async (ctx: CaseContext, path: string, absent: string, reason: string): Promise<string | undefined> =>
	text(await ctx.client.get(path)) === absent ? reason : undefined
const noSdCard = async (ctx: CaseContext): Promise<string | undefined> =>
	needs(ctx, `${WLIVE}/1/$stat/sdstate`, 'NONE', 'no SD card in WLive card slot 1')
const noUsbDrive = async (ctx: CaseContext): Promise<string | undefined> =>
	needs(ctx, '/$stat/usbvolname', 'NO DRIVE', 'no USB drive in the console')

// The transport and session commands have no state to snapshot, so they stay outside the Sandbox: with media in
// the console, the guard blocks them and the case fails instead of playing, recording or moving a session.
const card = (action: string, options: CompanionOptionValues): ActionPlan => ({
	...set(action, { card: '1', ...options }, [], undefined, []),
	precondition: noSdCard,
})

export const DISRUPTIVE_PLANS: Record<string, ActionPlan | ActionPlan[]> = {
	'set-solo': set('set-solo', { sel: CH, solo: '1' }, [{ path: `${CH}/$solo`, value: '1' }], {
		id: 'solo',
		options: { sel: CH, solo: '1' },
		value: true,
	}),
	'clear-solo': {
		precondition: async (ctx) =>
			SOLOS.every((path) => String(ctx.baseline(path)?.[0]?.value) === '0')
				? undefined
				: 'a strip is soloed on the console; Clear Solo would end that solo for the length of the case',
		steps: () => [
			{ action: 'set-solo', options: { sel: CH, solo: '1' } },
			{ action: 'set-solo', options: { sel: '/bus/16', solo: '1' } },
			{ action: 'clear-solo', options: {} },
		],
		expect: () => [
			{ path: `${CH}/$solo`, value: '0' },
			{ path: '/bus/16/$solo', value: '0' },
			{ path: '/$stat/solo', value: '0' },
		],
		sandbox: SOLOS,
	},
	'playback-action': { ...set('playback-action', { action: 'PLAY' }, [], undefined, []), precondition: noUsbDrive },
	'record-action': { ...set('record-action', { action: 'REC' }, [], undefined, []), precondition: noUsbDrive },
	'set-repeat': { ...set('set-repeat', { repeat: false }, [{ path: '/play/repeat', value: '0' }]), tier: 'disruptive' },
	'set-link': set('set-link', { link: 'PAR' }, [{ path: `${WLIVE}/sdlink`, value: 'PAR' }]),
	'set-auto-input': set('set-auto-input', { selection: '1' }, [{ path: `${WLIVE}/autoin`, value: '1' }]),
	'set-auto-stop': set('set-auto-stop', { selection: 'MAIN' }, [{ path: `${WLIVE}/auto_stop`, value: 'MAIN' }]),
	'set-auto-play': set('set-auto-play', { selection: 'MAIN' }, [{ path: `${WLIVE}/auto_play`, value: 'MAIN' }]),
	'set-auto-record': set('set-auto-record', { selection: 'MAIN' }, [{ path: `${WLIVE}/auto_rec`, value: 'MAIN' }]),
	'card-action': card('card-action', { action: 'PPAUSE' }),
	'open-session': card('open-session', { session: 1 }),
	'name-session': card('name-session', { name: 'LiveRun' }),
	'set-position': card('set-position', { position: 0 }),
	'add-marker': card('add-marker', {}),
	'edit-marker': card('edit-marker', { marker: 1 }),
	'goto-marker': card('goto-marker', { marker: 1 }),
	'set-solo-mute': set('set-solo-mute', { mute: '1' }, [{ path: '/cfg/solo/mute', value: '1' }]),
	'set-solo-dim': set('set-solo-dim', { dim: '1' }, [{ path: '/cfg/solo/$dim', value: '1' }], {
		id: 'solo-dim',
		options: { dim: '1' },
		value: true,
	}),
	'set-solo-mono': set('set-solo-mono', { mono: '1' }, [{ path: '/cfg/solo/$mono', value: '1' }], {
		id: 'solo-mono',
		options: { mono: '1' },
		value: true,
	}),
	'set-solo-swap': set('set-solo-swap', { swap: '1' }, [{ path: '/cfg/solo/$flip', value: '1' }], {
		id: 'solo-lr-swap',
		options: { swap: '1' },
		value: true,
	}),
	// Lower than the console's level, so the monitor gets quieter, not louder.
	'set-monitor-source-level': set('set-monitor-source-level', { mon: '1', level: -30, fadeDuration: 0 }, [
		{ path: '/cfg/mon/1/srclvl', value: -30 },
	]),
	'set-monitor-pfl-dim': set('set-monitor-pfl-dim', { mon: '1', dim: 21 }, [{ path: '/cfg/mon/1/pfldim', value: 21 }]),
	'talkback-on': set('talkback-on', { tb: 'A', solo: '1' }, [{ path: '/cfg/talk/A/$on', value: '1' }], {
		id: 'talkback',
		options: { tb: 'A', on: '1' },
		value: true,
	}),
	'talkback-mode': set('talkback-mode', { tb: 'A', mode: 'PUSH' }, [{ path: '/cfg/talk/A/mode', value: 'PUSH' }]),
	'talkback-monitor-dim': set('talkback-monitor-dim', { tb: 'A', dim: 21 }, [
		{ path: '/cfg/talk/A/mondim', value: 21 },
	]),
	'talkback-bus-dim': set('talkback-bus-dim', { tb: 'A', dim: 21 }, [{ path: '/cfg/talk/A/busdim', value: 21 }]),
	'talkback-individual-levels': set('talkback-individual-levels', { tb: 'A', mode: '0' }, [
		{ path: '/cfg/talk/A/indiv', value: '0' },
	]),
	'talkback-destination': {
		...set(
			'talkback-destination',
			{ tb: 'A', dest: '/bus/16', assign: '1' },
			[{ path: '/cfg/talk/A/B16', value: '1' }],
			{ id: 'talkback-assign', options: { tb: 'A', dest: '/bus/16', assign: '1' }, value: true },
		),
		tier: 'disruptive',
	},
	'set-gpio-mode': set('set-gpio-mode', { gpio: '2', mode: 'INNO' }, [{ path: '/$ctl/gpio/2/mode', value: 'INNO' }]),
	'set-gpio-state': set('set-gpio-state', { sel: '2', state: '1' }, [{ path: '/$ctl/gpio/2/gpstate', value: '1' }], {
		id: 'gpio-state',
		options: { sel: '2', state: '1' },
		value: true,
	}),
	'set-sof': [
		set('set-sof', { toggle: false, channel: CH }, [{ path: SOF, value: '40' }], {
			id: 'sof-active',
			options: { channel: CH },
			value: true,
		}),
		{
			...set('set-sof', { toggle: true, channel: CH }, [{ path: SOF, value: '0' }]),
			label: 'toggle off',
			steps: () => [
				{ action: 'set-sof', options: { toggle: false, channel: CH } },
				{ action: 'set-sof', options: { toggle: true, channel: CH } },
			],
		},
	],
	'set-selected': set('set-selected', { channel: CH }, [{ path: '/$ctl/$stat/selidx', value: '40' }]),
	'set-light-intensities': set(
		'set-light-intensities',
		{ lamp: '30', btns: '40', fadeDuration: 0 },
		[
			{ path: '/$ctl/cfg/lights/lamp', value: 30 },
			{ path: '/$ctl/cfg/lights/btns', value: 40 },
		],
		undefined,
		LIGHTS,
	),
	'main-alt-switch': set('main-alt-switch', { sel: '1' }, [{ path: '/io/altsw', value: '1' }], {
		id: 'main-alt-switch',
		options: { sel: '1' },
		value: true,
	}),
	// FX 4 holds ST-DL on the test console. Each press waits 250 ms for its subscribe gets and the case 200 ms after
	// it, so the taps come 450 to 550 ms apart.
	'fx-tap-tempo': {
		steps: () => Array.from({ length: 4 }, () => ({ action: 'fx-tap-tempo', options: { fx: String(TAP_FX) } })),
		expect: () => [{ path: `/fx/${TAP_FX}/time`, value: 500, tolerance: 60 }],
		sandbox: [`/fx/${TAP_FX}/time`],
		precondition: async (ctx) => {
			const model = text(await ctx.client.get(`/fx/${TAP_FX}/mdl`))
			return model === 'ST-DL' ? undefined : `FX ${TAP_FX} holds ${model}, not the ST-DL this case expects`
		},
	},
}
