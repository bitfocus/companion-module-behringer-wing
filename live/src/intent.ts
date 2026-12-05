import type { CompanionActionInfo } from '@companion-module/base'
import { getSendSources } from '../../src/actions/send-sources.ts'
import type { EqBandParameter } from '../../src/choices/eq.ts'
import {
	eqBandPath,
	parseStrip,
	resolveSel,
	sendSelPath,
	sendTapSelPath,
	type SendLeaf,
	type StripParam,
} from '../../src/paths/index.ts'
import type { Options } from './plan.ts'
import type { Sandbox } from './sandbox.ts'

export interface Intent {
	sets: string[]
	follows: string[]
}

export interface IntentContext {
	sandbox: Sandbox
	strips: string[]
}

export type IntentRule = (options: Options, context: IntentContext) => string[] | Intent

/** A model change replaces the parameters below it. */
const FOLLOWS: Partial<Record<StripParam, string>> = { eqModel: 'eq/', filterModel: 'flt/' }

export const optionText = (value: unknown): string =>
	typeof value === 'string' ? value : typeof value === 'number' || typeof value === 'boolean' ? String(value) : ''

const strip =
	(...params: StripParam[]): IntentRule =>
	(options) => {
		const sel = optionText(options.sel ?? options.channel)
		const paths = (list: (string | undefined)[]): string[] => list.filter((p) => p !== undefined)
		return {
			sets: paths(params.map((param) => resolveSel(sel, param))),
			follows: paths(params.map((param) => FOLLOWS[param] && `${sel}/${FOLLOWS[param]}`)),
		}
	}

const eachSend = (options: Options, path: (src: string, dest: string) => string | undefined): string[] => {
	const dest = optionText(options.dest)
	return getSendSources({ options } as CompanionActionInfo)
		.filter((src) => src !== dest)
		.map((src) => path(src, dest))
		.filter((p) => p !== undefined)
}

const send =
	(leaf: SendLeaf): IntentRule =>
	(options) =>
		eachSend(options, (src, dest) => sendSelPath(src, dest, leaf))

const eqBand: IntentRule = (options) => {
	const target = parseStrip(optionText(options.sel))
	const path = target && eqBandPath(target, optionText(options.band), optionText(options.parameter) as EqBandParameter)
	return path ? [path] : []
}

const insert: IntentRule = (options, context) => {
	const which = optionText(options.insert)
	const params: StripParam[] = [
		...(which.includes('pre') ? ['preInsertOn' as const] : []),
		...(which.includes('post') ? ['postInsertOn' as const] : []),
	]
	return strip(...params)(options, context)
}

const each = (ids: string[], rule: IntentRule): Record<string, IntentRule> =>
	Object.fromEntries(ids.map((id) => [id, rule]))

const DERIVED: Record<string, IntentRule> = {
	'set-main-connection': strip('mainConnectionGroup', 'mainConnectionIndex'),
	'set-alt-connection': strip('altConnectionGroup', 'altConnectionIndex'),
	'set-auto-source-switch': strip('autoSourceSwitch'),
	'set-main-alt': strip('altSource'),
	'set-scribble-light': strip('scribbleLight'),
	'set-scribble-light-color': strip('color'),
	'set-name': strip('name'),
	'set-icon': strip('icon'),
	'set-solo': strip('solo'),
	'clear-solo': (_, { strips }) => strips.map((s) => resolveSel(s, 'solo')).filter((p) => p !== undefined),
	'set-mute': strip('mute'),
	...each(['set-gain', 'store-gain', 'restore-gain', 'delta-gain', 'undo-delta-gain'], strip('gain')),
	...each(['set-fader', 'store-fader', 'restore-fader', 'fader-delta', 'undo-fader-delta'], strip('fader')),
	...each(['set-panorama', 'store-panorama', 'restore-panorama', 'panorama-delta', 'undo-panorama'], strip('pan')),
	'set-delay': strip('delayOn'),
	'set-delay-amount': strip('delayMode', 'delayAmount'),
	'set-gate-on': strip('gateOn'),
	'set-eq-on': strip('eqOn'),
	'set-dynamics-on': strip('dynamicsOn'),
	'set-eq-band': eqBand,
	'delta-eq-band': eqBand,
	'set-insert-on': insert,
	'set-send-mute': send('on'),
	'set-send-tap': (options) => eachSend(options, (src, dest) => sendTapSelPath(src, dest)?.path),
	'set-send-pan-link': send('plink'),
	'set-send-pre-always-on': send('pon'),
	...each(
		['set-send-fader', 'store-send-fader', 'restore-send-fader', 'delta-send-fader', 'undo-send-fader'],
		send('lvl'),
	),
	...each(
		['set-send-panorama', 'store-send-panorama', 'restore-send-panorama', 'delta-send-panorama', 'undo-send-panorama'],
		send('pan'),
	),
	'set-channel-filter-model': strip('filterModel'),
	'set-channel-eq-type': strip('eqModel'),
	'set-channel-process-order': strip('processOrder'),
	matrix_direct_in_level_on: strip('directInputOn'),
	matrix_direct_in_input: strip('directInputSource'),
	matrix_direct_in_invert: strip('directInputInvert'),
	...each(
		[
			'matrix_direct_in_set_fader',
			'matrix_direct_in_store_fader',
			'matrix_direct_in_recall_fader',
			'matrix_direct_in_delta_fader',
			'matrix_direct_in_undo_delta_fader',
		],
		strip('directInputLevel'),
	),
}

export function derivedIntent(actionId: string): IntentRule | undefined {
	return DERIVED[actionId]
}

export const emptyIntent = (): Intent => ({ sets: [], follows: [] })

export function mergeIntent(into: Intent, from: string[] | Intent): Intent {
	const add = Array.isArray(from) ? { sets: from, follows: [] } : from
	for (const path of add.sets) if (!into.sets.includes(path)) into.sets.push(path)
	for (const path of add.follows) if (!into.follows.includes(path)) into.follows.push(path)
	return into
}

export function covers(intent: Intent, path: string): boolean {
	return intent.sets.includes(path) || intent.follows.some((f) => (f.endsWith('/') ? path.startsWith(f) : path === f))
}

export interface SentSet {
	path: string
	value: string
}

const QUERIES = new Set(['?', '*'])

// A node query such as `,s ?` carries an argument but is a Get.
export function setsOf(sent: readonly { address: string; argument?: unknown }[]): SentSet[] {
	return sent
		.filter(
			(c) =>
				c.argument !== undefined &&
				!c.address.startsWith('/*') &&
				c.address !== '/?' &&
				!(typeof c.argument === 'string' && QUERIES.has(c.argument)),
		)
		.map((c) => ({ path: c.address, value: optionText(c.argument) }))
}

export function moduleSideEffects(sets: SentSet[], intent: Intent): SentSet[] {
	const outside = new Map<string, SentSet>()
	for (const set of sets) if (!intent.sets.includes(set.path)) outside.set(set.path, set)
	return [...outside.values()]
}
