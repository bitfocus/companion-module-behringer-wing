import type { CompanionOptionValues, JsonValue } from '@companion-module/base'
import inventory from './inventory.json' with { type: 'json' }
import { pause, readBack, type CaseContext, type ConsoleCase, type Expectation, type Tier } from './harness.ts'
import type { OscArg } from './wing-client.ts'

interface InventoryAction {
	name: string
	tier: string
	note?: string
	options: CompanionOptionValues
	sets: string[]
}

export interface Baseline {
	text(path: string): string
	num(path: string): number
}

export interface Step {
	action: string
	options: CompanionOptionValues
}

export interface FeedbackCheck {
	id: string
	options: CompanionOptionValues
	value: JsonValue
}

/** Its functions get the Sandbox's values from before the run. */
export interface ActionPlan {
	label?: string
	skip?: string
	steps?: (b: Baseline) => Step[]
	expect?: (b: Baseline) => Expectation[]
	feedback?: (b: Baseline) => FeedbackCheck
	result?: (b: Baseline) => JsonValue
	/** A returned text skips the case with that reason. */
	precondition?: (ctx: CaseContext, b: Baseline) => Promise<string | undefined>
}

const CH = '/ch/40'
const MTX = '/mtx/8'
const fade = { fadeDuration: 0 }

const plain = (
	action: string,
	options: CompanionOptionValues,
	expect: Expectation[],
	feedback?: FeedbackCheck,
): ActionPlan => ({
	steps: () => [{ action, options }],
	expect: () => expect,
	feedback: feedback && (() => feedback),
})

const storeRestore = (store: Step, away: Step, restore: Step, path: string): ActionPlan => ({
	steps: () => [store, away, restore],
	expect: (b) => [{ path, value: b.num(path) }],
})

/** Adjust from the snapshot value; with `undo`, Undo then reads back the snapshot value. */
const adjust = (
	step: Step,
	path: string,
	delta: number,
	min: number,
	max: number,
	undo?: Step,
	before?: Step[],
): ActionPlan => ({
	steps: () => [...(before ?? []), step, ...(undo ? [undo] : [])],
	expect: (b) => {
		const start = before ? Number(before.at(-1)?.options.level ?? before.at(-1)?.options.value) : b.num(path)
		return [{ path, value: undo ? start : Math.min(max, Math.max(min, start + delta)) }]
	},
})

const SEND = { src: CH, dest: '/bus/16' }
const SEND_MX = { src: CH, dest: '/mtx/8' }
const OSC = { path: `${CH}/fdr` }

/** An action id with no entry runs the inventory's options and expects its dry-run sets. */
export const ACTION_PLANS: Record<string, ActionPlan | ActionPlan[]> = {
	'set-alt-connection': plain('set-alt-connection', { channel: CH, group: 'OFF', index: 5 }, [
		{ path: `${CH}/in/conn/altgrp`, value: 'OFF' },
		{ path: `${CH}/in/conn/altin`, value: '5' },
	]),
	'set-main-connection': {
		label: 'same source as before',
		precondition: async (ctx) => {
			const m = await ctx.startModule()
			await m.press('set-alt-connection', { channel: CH, group: 'OFF', index: 5 })
			await pause(300)
			const altin = (await ctx.client.get(`${CH}/in/conn/altin`)).args[0]?.value
			await m.stop()
			return altin === '5'
				? undefined
				: `the alt connection check read altin ${String(altin)} for index 5, so the same index on the main connection would move Channel 40 to another source`
		},
		steps: (b) => [
			{
				action: 'set-main-connection',
				options: { channel: CH, group: b.text(`${CH}/in/conn/grp`), index: Number(b.text(`${CH}/in/conn/in`)) },
			},
		],
		expect: (b) => [
			{ path: `${CH}/in/conn/grp`, value: b.text(`${CH}/in/conn/grp`) },
			{ path: `${CH}/in/conn/in`, value: b.text(`${CH}/in/conn/in`) },
		],
	},
	'set-auto-source-switch': plain('set-auto-source-switch', { channel: CH, auto_source: '1' }, [
		{ path: `${CH}/in/set/srcauto`, value: '1' },
	]),
	'set-main-alt': [
		plain('set-main-alt', { channel: CH, main_alt: '1' }, [{ path: `${CH}/in/set/altsrc`, value: '1' }]),
		{
			...plain('set-main-alt', { channel: CH, main_alt: '-1' }, [{ path: `${CH}/in/set/altsrc`, value: '1' }]),
			label: 'toggle',
		},
	],
	'set-scribble-light': [
		plain('set-scribble-light', { sel: CH, led: '1' }, [{ path: `${CH}/led`, value: '1' }]),
		{ ...plain('set-scribble-light', { sel: CH, led: '-1' }, [{ path: `${CH}/led`, value: '1' }]), label: 'toggle' },
		{
			...plain('set-scribble-light', { sel: '/bus/16', led: '0' }, [{ path: '/bus/16/led', value: '0' }]),
			label: 'bus',
		},
		{
			...plain('set-scribble-light', { sel: '/dca/16', led: '0' }, [{ path: '/dca/16/led', value: '0' }]),
			label: 'dca',
		},
	],
	'set-scribble-light-color': [
		{
			...plain('set-scribble-light-color', { sel: CH, color: '9' }, [{ path: `${CH}/col`, value: '9' }]),
			label: 'Red on a channel',
		},
		{
			...plain('set-scribble-light-color', { sel: MTX, color: '1' }, [{ path: `${MTX}/col`, value: '1' }]),
			label: 'Gray Blue on a matrix',
		},
	],
	'set-name': [
		plain('set-name', { sel: CH, name: 'LiveRun' }, [{ path: `${CH}/name`, value: 'LiveRun' }]),
		{
			...plain('set-name', { sel: '/dca/16', name: 'LiveRun D' }, [{ path: '/dca/16/name', value: 'LiveRun D' }]),
			label: 'dca',
		},
	],
	'set-icon': plain('set-icon', { sel: CH, icon: '7' }, [{ path: `${CH}/icon`, value: '7' }]),
	'set-gain': { skip: GAIN_SKIP() },
	'store-gain': { skip: GAIN_SKIP() },
	'restore-gain': { skip: GAIN_SKIP() },
	'delta-gain': { skip: GAIN_SKIP() },
	'undo-delta-gain': { skip: GAIN_SKIP() },
	'set-mute': [
		plain('set-mute', { sel: CH, mute: '0' }, [{ path: `${CH}/mute`, value: '0' }], {
			id: 'mute',
			options: { sel: CH, mute: '0' },
			value: true,
		}),
		{
			...plain('set-mute', { sel: '/bus/16', mute: '1' }, [{ path: '/bus/16/mute', value: '1' }], {
				id: 'mute',
				options: { sel: '/bus/16', mute: '1' },
				value: true,
			}),
			label: 'bus',
		},
		{
			...plain('set-mute', { sel: MTX, mute: '1' }, [{ path: `${MTX}/mute`, value: '1' }], {
				id: 'mute',
				options: { sel: MTX, mute: '1' },
				value: true,
			}),
			label: 'matrix',
		},
		{
			...plain('set-mute', { sel: '/dca/16', mute: '-1' }, [{ path: '/dca/16/mute', value: '1' }], {
				id: 'mute',
				options: { sel: '/dca/16', mute: '1' },
				value: true,
			}),
			label: 'dca toggle',
		},
	],
	'set-fader': [
		plain('set-fader', { sel: CH, level: 3.7, ...fade }, [{ path: `${CH}/fdr`, value: 3.7 }], {
			id: 'fader-level',
			options: { sel: CH, comparison: 'gt', level: 3 },
			value: true,
		}),
		{
			...plain('set-fader', { sel: CH, level: -6, fadeDuration: 1000 }, [{ path: `${CH}/fdr`, value: -6 }]),
			label: 'with fade',
		},
		{
			...plain('set-fader', { sel: '/bus/16', level: -10, ...fade }, [{ path: '/bus/16/fdr', value: -10 }]),
			label: 'bus',
		},
		{ ...plain('set-fader', { sel: MTX, level: -10, ...fade }, [{ path: `${MTX}/fdr`, value: -10 }]), label: 'matrix' },
		{
			...plain('set-fader', { sel: '/dca/16', level: -5, ...fade }, [{ path: '/dca/16/fdr', value: -5 }]),
			label: 'dca',
		},
	],
	'store-fader': storeRestore(
		{ action: 'store-fader', options: { sel: CH } },
		{ action: 'set-fader', options: { sel: CH, level: -30, ...fade } },
		{ action: 'restore-fader', options: { sel: CH, ...fade } },
		`${CH}/fdr`,
	),
	'restore-fader': {
		...storeRestore(
			{ action: 'store-fader', options: { sel: CH } },
			{ action: 'set-fader', options: { sel: CH, level: -30, ...fade } },
			{ action: 'restore-fader', options: { sel: CH, fadeDuration: 500 } },
			`${CH}/fdr`,
		),
		label: 'with fade',
	},
	'fader-delta': adjust({ action: 'fader-delta', options: { sel: CH, delta: -6, ...fade } }, `${CH}/fdr`, -6, -144, 10),
	'undo-fader-delta': adjust(
		{ action: 'fader-delta', options: { sel: CH, delta: -6, ...fade } },
		`${CH}/fdr`,
		-6,
		-144,
		10,
		{ action: 'undo-fader-delta', options: { sel: CH, ...fade } },
	),
	'set-panorama': [
		plain('set-panorama', { sel: CH, pan: 37, ...fade }, [{ path: `${CH}/pan`, value: 37 }]),
		{
			...plain('set-panorama', { sel: CH, pan: -20, fadeDuration: 500 }, [{ path: `${CH}/pan`, value: -20 }]),
			label: 'with fade',
		},
		{
			...plain('set-panorama', { sel: '/bus/16', pan: 25, ...fade }, [{ path: '/bus/16/pan', value: 25 }]),
			label: 'bus',
		},
		{
			...plain('set-panorama', { sel: MTX, pan: -25, ...fade }, [{ path: `${MTX}/pan`, value: -25 }]),
			label: 'matrix',
		},
	],
	'store-panorama': storeRestore(
		{ action: 'store-panorama', options: { sel: CH } },
		{ action: 'set-panorama', options: { sel: CH, pan: 50, ...fade } },
		{ action: 'restore-panorama', options: { sel: CH, ...fade } },
		`${CH}/pan`,
	),
	'restore-panorama': { skip: 'covered by the store-panorama case, which presses Store, Set and Restore' },
	'panorama-delta': adjust(
		{ action: 'panorama-delta', options: { sel: CH, pan: 30, ...fade } },
		`${CH}/pan`,
		30,
		-100,
		100,
	),
	'undo-panorama': adjust(
		{ action: 'panorama-delta', options: { sel: CH, pan: 30, ...fade } },
		`${CH}/pan`,
		30,
		-100,
		100,
		{ action: 'undo-panorama', options: { sel: CH, ...fade } },
	),
	'set-delay': [
		plain('set-delay', { sel: CH, delay: '1' }, [{ path: `${CH}/in/set/dlyon`, value: '1' }]),
		{ ...plain('set-delay', { sel: '/bus/16', delay: '1' }, [{ path: '/bus/16/dly/on', value: '1' }]), label: 'bus' },
		{
			...plain('set-delay', { sel: MTX, delay: '-1' }, [{ path: `${MTX}/dly/on`, value: '1' }]),
			label: 'matrix toggle',
		},
	],
	'set-delay-amount': [
		plain('set-delay-amount', { sel: CH, mode: 'FT', amount_ft: 185.5 }, [
			{ path: `${CH}/in/set/dlymode`, value: 'FT' },
			{ path: `${CH}/in/set/dly`, value: 185.5, tolerance: 0.5 },
		]),
		{
			...plain('set-delay-amount', { sel: '/bus/16', mode: 'MS', amount_ms: 12.5 }, [
				{ path: '/bus/16/dly/mode', value: 'MS' },
				{ path: '/bus/16/dly/dly', value: 12.5, tolerance: 0.5 },
			]),
			label: 'bus',
		},
		{
			...plain('set-delay-amount', { sel: MTX, mode: 'SMP', amount_samples: 100 }, [
				{ path: `${MTX}/dly/mode`, value: 'SMP' },
				{ path: `${MTX}/dly/dly`, value: 100, tolerance: 1 },
			]),
			label: 'matrix',
		},
	],
	'set-gate-on': plain('set-gate-on', { sel: CH, enable: '1' }, [{ path: `${CH}/gate/on`, value: '1' }]),
	'set-eq-on': [
		plain('set-eq-on', { sel: CH, enable: '0' }, [{ path: `${CH}/eq/on`, value: '0' }]),
		{
			...plain('set-eq-on', { sel: MTX, enable: '-1' }, [{ path: `${MTX}/eq/on`, value: '1' }]),
			label: 'matrix toggle',
		},
	],
	'set-eq-band': [
		plain('set-eq-band', { sel: CH, band: '1', parameter: 'frequency', frequency: 8030 }, [
			{ path: `${CH}/eq/1f`, value: 8030, relative: 0.01 },
		]),
		{
			...plain('set-eq-band', { sel: MTX, band: '6', parameter: 'gain', gain: -4.5 }, [
				{ path: `${MTX}/eq/6g`, value: -4.5 },
			]),
			label: 'matrix band 6 gain',
		},
		{
			...plain('set-eq-band', { sel: '/bus/16', band: 'h', parameter: 'q', q: 2.5 }, [
				{ path: '/bus/16/eq/hq', value: 2.5, relative: 0.02 },
			]),
			label: 'bus high band Q',
		},
		{
			...plain('set-eq-band', { sel: '/bus/16', band: '2', parameter: 'gain', gain: 3 }, [
				{ path: '/bus/16/eq/2g', value: 3 },
			]),
			label: 'whole-number gain',
		},
		{
			...plain('set-eq-band', { sel: MTX, band: '3', parameter: 'frequency', frequency: 1000 }, [
				{ path: `${MTX}/eq/3f`, value: 1000, relative: 0.01 },
			]),
			label: 'whole-number frequency on a matrix',
		},
		{
			...plain('set-eq-band', { sel: MTX, band: '3', parameter: 'frequency', frequency: 1000.5 }, [
				{ path: `${MTX}/eq/3f`, value: 1000.5, relative: 0.01 },
			]),
			label: 'fractional frequency on a matrix',
		},
	],
	'delta-eq-band': [
		adjust(
			{ action: 'delta-eq-band', options: { sel: CH, band: '1', parameter: 'gain', gain: 3 } },
			`${CH}/eq/1g`,
			3,
			-15,
			15,
		),
		{
			...adjust(
				{ action: 'delta-eq-band', options: { sel: CH, band: '2', parameter: 'frequency', frequency: 1 } },
				`${CH}/eq/2f`,
				0,
				20,
				20000,
			),
			expect: (b) => [{ path: `${CH}/eq/2f`, value: b.num(`${CH}/eq/2f`) * 2, relative: 0.01 }],
			label: 'frequency up one octave',
		},
		{
			...adjust(
				{ action: 'delta-eq-band', options: { sel: CH, band: '3', parameter: 'q', q: 0.5 } },
				`${CH}/eq/3q`,
				0.5,
				0.44,
				10,
			),
			label: 'Q',
		},
		{
			...adjust(
				{ action: 'delta-eq-band', options: { sel: MTX, band: '1', parameter: 'gain', gain: 3 } },
				`${MTX}/eq/1g`,
				3,
				-15,
				15,
			),
			label: 'gain from 0 dB to a whole number',
		},
	],
	'set-dynamics-on': plain('set-dynamics-on', { sel: CH, enable: '0' }, [{ path: `${CH}/dyn/on`, value: '0' }]),
	'set-send-fader': [
		plain('set-send-fader', { ...SEND, level: 3.7, ...fade }, [{ path: `${CH}/send/16/lvl`, value: 3.7 }], {
			id: 'send-level',
			options: { ...SEND, comparison: 'gt', level: 3 },
			value: true,
		}),
		{
			...plain('set-send-fader', { ...SEND_MX, level: -12, ...fade }, [{ path: `${CH}/send/MX8/lvl`, value: -12 }]),
			label: 'to matrix',
		},
		{
			...plain('set-send-fader', { src: CH, dest: '/main/1', level: -3, ...fade }, [
				{ path: `${CH}/main/1/lvl`, value: -3 },
			]),
			label: 'to main',
		},
		{
			...plain('set-send-fader', { src: '/bus/16', dest: '/mtx/8', level: -20, ...fade }, [
				{ path: '/bus/16/send/MX8/lvl', value: -20 },
			]),
			label: 'bus to matrix',
		},
		{
			...plain('set-send-fader', { ...SEND, level: -10, fadeDuration: 500 }, [
				{ path: `${CH}/send/16/lvl`, value: -10 },
			]),
			label: 'with fade',
		},
	],
	'store-send-fader': storeRestore(
		{ action: 'store-send-fader', options: SEND_MX },
		{ action: 'set-send-fader', options: { ...SEND_MX, level: -30, ...fade } },
		{ action: 'restore-send-fader', options: { ...SEND_MX, ...fade } },
		`${CH}/send/MX8/lvl`,
	),
	'restore-send-fader': {
		...storeRestore(
			{ action: 'store-send-fader', options: SEND },
			{ action: 'set-send-fader', options: { ...SEND, level: -30, ...fade } },
			{ action: 'restore-send-fader', options: { ...SEND, ...fade } },
			`${CH}/send/16/lvl`,
		),
		label: 'stored at -oo',
	},
	'delta-send-fader': [
		adjust(
			{ action: 'delta-send-fader', options: { ...SEND, delta: 6, ...fade } },
			`${CH}/send/16/lvl`,
			6,
			-144,
			10,
			undefined,
			[{ action: 'set-send-fader', options: { ...SEND, level: -10, ...fade } }],
		),
		{
			label: 'up from -oo',
			steps: () => [{ action: 'delta-send-fader', options: { ...SEND, delta: 6, ...fade } }],
			expect: () => [{ path: `${CH}/send/16/lvl`, value: -84 }],
		},
	],
	'undo-send-fader': adjust(
		{ action: 'delta-send-fader', options: { ...SEND, delta: 6, ...fade } },
		`${CH}/send/16/lvl`,
		6,
		-144,
		10,
		{ action: 'undo-send-fader', options: { ...SEND, ...fade } },
		[{ action: 'set-send-fader', options: { ...SEND, level: -10, ...fade } }],
	),
	'set-send-mute': [
		plain('set-send-mute', { ...SEND, mute: '0' }, [{ path: `${CH}/send/16/on`, value: '1' }], {
			id: 'send-mute',
			options: { ...SEND, mute: '0' },
			value: true,
		}),
		{ ...plain('set-send-mute', { ...SEND, mute: '-1' }, [{ path: `${CH}/send/16/on`, value: '1' }]), label: 'toggle' },
		{
			...plain('set-send-mute', { ...SEND_MX, mute: '1' }, [{ path: `${CH}/send/MX8/on`, value: '0' }]),
			label: 'to matrix',
		},
		{
			...plain('set-send-mute', { src: CH, dest: '/main/1', mute: '1' }, [{ path: `${CH}/main/1/on`, value: '0' }]),
			label: 'to main',
		},
		{
			...plain('set-send-mute', { src: '/bus/16', dest: '/mtx/8', mute: '0' }, [
				{ path: '/bus/16/send/MX8/on', value: '1' },
			]),
			label: 'bus source',
		},
	],
	'set-send-panorama': [
		plain('set-send-panorama', { ...SEND_MX, pan: 37, ...fade }, [{ path: `${CH}/send/MX8/pan`, value: 37 }]),
		{
			label: 'linked send to a bus',
			steps: () => [{ action: 'set-send-panorama', options: { ...SEND, pan: 37, ...fade } }],
			expect: (b) => [{ path: `${CH}/send/16/pan`, value: b.num(`${CH}/send/16/pan`) }],
		},
	],
	'store-send-panorama': storeRestore(
		{ action: 'store-send-panorama', options: SEND_MX },
		{ action: 'set-send-panorama', options: { ...SEND_MX, pan: 60, ...fade } },
		{ action: 'restore-send-panorama', options: { ...SEND_MX, ...fade } },
		`${CH}/send/MX8/pan`,
	),
	'restore-send-panorama': { skip: 'covered by the store-send-panorama case, which presses Store, Set and Restore' },
	'delta-send-panorama': adjust(
		{ action: 'delta-send-panorama', options: { ...SEND_MX, delta: 40, ...fade } },
		`${CH}/send/MX8/pan`,
		40,
		-100,
		100,
	),
	'undo-send-panorama': adjust(
		{ action: 'delta-send-panorama', options: { ...SEND_MX, delta: 40, ...fade } },
		`${CH}/send/MX8/pan`,
		40,
		-100,
		100,
		{ action: 'undo-send-panorama', options: { ...SEND_MX, ...fade } },
	),
	'set-insert-on': [
		plain('set-insert-on', { insert: 'pre', sel: CH, enable: '1' }, [{ path: `${CH}/preins/on`, value: '1' }], {
			id: 'insert-on',
			options: { insert: 'pre', sel: CH, on: '1' },
			value: true,
		}),
		{
			...plain('set-insert-on', { insert: 'post', sel: CH, enable: '1' }, [{ path: `${CH}/postins/on`, value: '1' }], {
				id: 'insert-on',
				options: { insert: 'post', sel: CH, on: '1' },
				value: true,
			}),
			label: 'post',
		},
	],
	'send-osc': plain('send-osc', { path: `${CH}/fdr`, type: 'float', value: '-12' }, [
		{ path: `${CH}/fdr`, value: -12 },
	]),
	'read-osc-value': {
		steps: () => [{ action: 'read-osc-value', options: OSC }],
		expect: () => [],
		result: (b) => b.num(`${CH}/fdr`),
	},
	'set-osc-value': plain('set-osc-value', { ...OSC, value: -20, ...fade }, [{ path: `${CH}/fdr`, value: -20 }], {
		id: 'osc-value-matches',
		options: { path: `${CH}/fdr`, comparison: 'eq', value: '-20' },
		value: true,
	}),
	'adjust-osc-value': adjust({ action: 'adjust-osc-value', options: { ...OSC, delta: -6 } }, `${CH}/fdr`, -6, -144, 10),
	'undo-osc-adjust': adjust({ action: 'adjust-osc-value', options: { ...OSC, delta: -6 } }, `${CH}/fdr`, -6, -144, 10, {
		action: 'undo-osc-adjust',
		options: { ...OSC, ...fade },
	}),
	'store-osc-value': storeRestore(
		{ action: 'store-osc-value', options: OSC },
		{ action: 'set-osc-value', options: { ...OSC, value: -30, ...fade } },
		{ action: 'restore-osc-value', options: { ...OSC, ...fade } },
		`${CH}/fdr`,
	),
	'restore-osc-value': {
		...storeRestore(
			{ action: 'store-osc-value', options: OSC },
			{ action: 'set-osc-value', options: { ...OSC, value: -30, ...fade } },
			{ action: 'restore-osc-value', options: { ...OSC, fadeDuration: 500 } },
			`${CH}/fdr`,
		),
		label: 'with fade',
	},
	'set-channel-filter-model': plain('set-channel-filter-model', { channel: CH, filter: 'MAX' }, [
		{ path: `${CH}/flt/mdl`, value: 'MAX' },
	]),
	'set-channel-eq-type': [
		plain('set-channel-eq-type', { channel: CH, model: 'SOUL' }, [{ path: `${CH}/eq/mdl`, value: 'SOUL' }]),
		{
			...plain('set-channel-eq-type', { channel: CH, model: 'PULSAR' }, [{ path: `${CH}/eq/mdl`, value: 'PULSAR' }]),
			label: 'Pulsar',
		},
	],
	'set-channel-process-order': plain('set-channel-process-order', { channel: CH, order: 'GEID' }, [
		{ path: `${CH}/proc`, value: 'GEID' },
	]),
	matrix_direct_in_level_on: [
		{
			...plain('matrix_direct_in_level_on', { sel: MTX, mute: '1' }, [{ path: `${MTX}/dir/on`, value: '0' }]),
			label: 'mute',
		},
		{
			...plain('matrix_direct_in_level_on', { sel: MTX, mute: '-1' }, [{ path: `${MTX}/dir/on`, value: '1' }]),
			label: 'toggle',
		},
	],
	matrix_direct_in_input: plain('matrix_direct_in_input', { sel: MTX, source: 'MON.BUS' }, [
		{ path: `${MTX}/dir/in`, value: 'MON.BUS' },
	]),
	matrix_direct_in_invert: plain('matrix_direct_in_invert', { sel: MTX, invert: '1' }, [
		{ path: `${MTX}/dir/inv`, value: '1' },
	]),
	matrix_direct_in_set_fader: [
		plain('matrix_direct_in_set_fader', { sel: MTX, level: -20, ...fade }, [{ path: `${MTX}/dir/lvl`, value: -20 }], {
			id: 'fader-level',
			options: { sel: `${MTX}/dir`, comparison: 'lt', level: -15 },
			value: true,
		}),
	],
	matrix_direct_in_store_fader: {
		skip: 'covered by the matrix_direct_in_recall_fader case, which presses Set, Store, Set and Recall',
	},
	matrix_direct_in_recall_fader: {
		steps: () => [
			{ action: 'matrix_direct_in_set_fader', options: { sel: MTX, level: -20, ...fade } },
			{ action: 'matrix_direct_in_store_fader', options: { sel: MTX } },
			{ action: 'matrix_direct_in_set_fader', options: { sel: MTX, level: -40, ...fade } },
			{ action: 'matrix_direct_in_recall_fader', options: { sel: MTX, ...fade } },
		],
		expect: () => [{ path: `${MTX}/dir/lvl`, value: -20 }],
	},
	matrix_direct_in_delta_fader: adjust(
		{ action: 'matrix_direct_in_delta_fader', options: { sel: MTX, delta: -6, ...fade } },
		`${MTX}/dir/lvl`,
		-6,
		-144,
		10,
		undefined,
		[{ action: 'matrix_direct_in_set_fader', options: { sel: MTX, level: -20, ...fade } }],
	),
	matrix_direct_in_undo_delta_fader: adjust(
		{ action: 'matrix_direct_in_delta_fader', options: { sel: MTX, delta: -6, ...fade } },
		`${MTX}/dir/lvl`,
		-6,
		-144,
		10,
		{ action: 'matrix_direct_in_undo_delta_fader', options: { sel: MTX, ...fade } },
		[{ action: 'matrix_direct_in_set_fader', options: { sel: MTX, level: -20, ...fade } }],
	),
	'set-repeat': { skip: 'sets /play/repeat, a USB player setting outside the Sandbox strips' },
	'talkback-destination': { skip: 'sets /cfg/talk/A/B16, talkback configuration outside the Sandbox strips' },
}

function GAIN_SKIP(): string {
	return "Channel 40's gain is the preamp gain of its source (AES50 A 45), which every strip on that source shares: outside the Sandbox"
}

function inventoryPlan(entry: InventoryAction, id: string): ActionPlan {
	const expect = entry.sets.map((s): Expectation => {
		const [path, raw] = s.replace(/ \[[^\]]+\]$/, '').split('=')
		const n = Number(raw)
		return { path, value: raw !== '' && Number.isFinite(n) ? n : raw }
	})
	return plain(id, entry.options, expect)
}

function baselineOf(ctx: CaseContext): Baseline {
	const get = (path: string): OscArg[] => {
		const args = ctx.baseline(path)
		if (!args) throw new Error(`The snapshot has no ${path}`)
		return args
	}
	return {
		text: (path) => String(get(path)[0]?.value ?? ''),
		num: (path) => {
			const args = get(path)
			return typeof args[2]?.value === 'number' ? args[2].value : Number(args[0]?.value)
		},
	}
}

function caseFromPlan(id: string, tier: Tier, plan: ActionPlan): ConsoleCase {
	const name = plan.label ? `${id} (${plan.label})` : id
	return {
		name,
		tier,
		group: 'action',
		skip: plan.skip,
		run: async (ctx) => {
			const b = baselineOf(ctx)
			const reason = await plan.precondition?.(ctx, b)
			if (reason) {
				ctx.record({ action: id, outcome: 'skip', note: reason })
				return
			}
			const m = await ctx.startModule()
			const fb = plan.feedback?.(b)
			const placed = fb && m.host.placeFeedback(fb.id, fb.options)
			let result: unknown
			for (const step of plan.steps?.(b) ?? []) {
				result = await m.press(step.action, step.options)
				const longest = Number(step.options.fadeDuration ?? 0)
				await pause(longest + 200)
			}
			await pause(300)
			for (const row of await readBack(ctx, plan.expect?.(b) ?? [])) ctx.record({ action: id, ...row })
			if (plan.result) {
				const want = plan.result(b)
				ctx.record({
					action: id,
					path: 'action result',
					expected: JSON.stringify(want),
					actual: JSON.stringify(result),
					outcome:
						typeof want === 'number' && typeof result === 'number'
							? Math.abs(want - result) < 0.05
								? 'pass'
								: 'fail'
							: want === result
								? 'pass'
								: 'fail',
				})
			}
			if (fb && placed) {
				await m.host.until(() => placed.value === fb.value, { timeout: 2000 }).catch(() => undefined)
				ctx.record({
					action: id,
					path: `feedback ${fb.id}`,
					expected: JSON.stringify(fb.value),
					actual: JSON.stringify(placed.value),
					outcome: placed.value === fb.value ? 'pass' : 'fail',
				})
			}
			const problems = m.problems()
			if (problems.length > 0)
				ctx.record({ action: id, path: 'module log', outcome: 'fail', actual: problems.join(' / ') })
		},
	}
}

export function actionCases(): ConsoleCase[] {
	const actions = (inventory as unknown as { actions: Record<string, InventoryAction> }).actions
	const cases: ConsoleCase[] = []
	for (const [id, entry] of Object.entries(actions)) {
		const tier = (entry.tier.replace('?', '') || 'never') as Tier
		const plans = ACTION_PLANS[id] ?? inventoryPlan(entry, id)
		for (const plan of Array.isArray(plans) ? plans : [plans]) cases.push(caseFromPlan(id, tier, plan))
	}
	return cases
}
