// Everything the generator cannot infer from the definitions and the schema, in one place: actions that destroy what
// the snapshot cannot restore, fixed options, preconditions the tool does not set up, and the variant names the console
// verification table already uses.

import type { CompanionOptionValues } from '@companion-module/base'
import { getTalkbackAssignCommand } from '../../src/actions/utils.ts'
import { ConfigurationCommands } from '../../src/commands/config.ts'
import { ControlCommands } from '../../src/commands/control.ts'
import { Desk, IO, Player, Solo, WLive } from '../../src/commands/index.ts'
import { optionText as text, type IntentRule } from './intent.ts'
import type { Sandbox } from './sandbox.ts'

export interface Override {
	/** Why the action destroys state or data the snapshot cannot bring back; it is never pressed and no flag changes that. */
	destructive?: string
	options?: (sandbox: Sandbox) => CompanionOptionValues
	/** The case is listed but never pressed. */
	skip?: string
	/**
	 * Generated variant text → the text of an existing row in the verification table. A row several variants map to
	 * stands for all of them: a run verifies it only when each of them passed.
	 */
	docVariants?: Record<string, string>
	intent?: IntentRule
}

const NEEDS_CARD = 'needs an SD card with sessions in the WLive card'
const FREE_TEXT_VALUES = 'free-text values with no override yet'

const fader = (sandbox: Sandbox): string => `${sandbox.strips[0]}/fdr`

const fixed =
	(...paths: string[]): IntentRule =>
	() =>
		paths
const pathOption: IntentRule = (options) => [text(options.path)]
const sourceOptions = (sandbox: Sandbox): CompanionOptionValues => {
	const [group, source] = sandbox.source.split('.')
	return { group, source: Number(source) }
}
const sourceParam = (param: string): Override => ({
	options: sourceOptions,
	intent: (options) => [IO.sourceParam(text(options.group), Number(options.source), param)],
})
const monitor =
	(leaf: (node: number) => string): IntentRule =>
	(options) => [leaf(Number(options.mon))]
const talkback =
	(leaf: (talkback: string) => string): IntentRule =>
	(options) => [leaf(text(options.tb))]

const rows = (...groups: [string, string[]][]): Record<string, string> =>
	Object.fromEntries(groups.flatMap(([row, variants]) => variants.map((variant) => [variant, row])))

const OTHER_STRIPS = ['Aux', 'Bus', 'Matrix', 'Main']
const EVERY_STRIP = ['Channel', ...OTHER_STRIPS, 'DCA']
const EQ_STRIPS = ['Channel', ...OTHER_STRIPS]
const noFade = (variants: string[]): string[] => variants.map((v) => `${v}, no fade`)

const OVERRIDES: Record<string, Override> = {
	'set-mute': {
		docVariants: rows(['Channel, mute/unmute', ['Channel']], ['Aux, bus, matrix, main', OTHER_STRIPS]),
	},
	'set-fader': {
		docVariants: rows(['Aux, bus, matrix, main', noFade(OTHER_STRIPS)], ['DCA', ['DCA, no fade']]),
	},
	'set-gain': {
		docVariants: rows(['Channel', ['Channel, no fade', 'Channel, with fade']], ['Aux', ['Aux, no fade']]),
	},
	'set-panorama': {
		docVariants: rows(
			['Channel, no fade, with fade', ['Channel, no fade', 'Channel, with fade']],
			['Aux, bus, matrix, main', noFade(OTHER_STRIPS)],
		),
	},
	'set-send-fader': {
		docVariants: rows(
			[
				'Channel or aux to bus',
				[
					'Channel to bus, no fade',
					'Channel to bus, with fade',
					'Aux to bus, no fade',
					'Channel and aux to bus, no fade',
				],
			],
			['Channel or aux to matrix', ['Channel to matrix, no fade', 'Aux to matrix, no fade']],
			['Channel or aux to main', ['Channel to main, no fade', 'Aux to main, no fade']],
			['Bus to bus, matrix or main', ['Bus to bus, no fade', 'Bus to matrix, no fade', 'Bus to main, no fade']],
			['Main to matrix', ['Main to matrix, no fade']],
		),
	},
	'set-send-panorama': {
		docVariants: rows(
			[
				'Channel or aux to bus',
				[
					'Channel to bus, no fade',
					'Channel to bus, with fade',
					'Aux to bus, no fade',
					'Channel and aux to bus, no fade',
				],
			],
			['Channel or aux to matrix', ['Channel to matrix, no fade', 'Aux to matrix, no fade']],
		),
	},
	'set-send-mute': {
		docVariants: rows(
			['Channel or aux to bus, mute/unmute', ['Channel to bus', 'Aux to bus', 'Channel and aux to bus']],
			['Toggle', ['Channel to bus, toggle']],
			['To matrix, to main', ['Channel to matrix', 'Channel to main', 'Aux to matrix', 'Aux to main']],
			['Bus or main source', ['Bus to bus', 'Bus to matrix', 'Bus to main', 'Main to matrix']],
		),
	},
	'set-solo': { docVariants: rows(['On/off', EVERY_STRIP], ['Toggle', ['Channel, toggle']]) },
	'set-name': { docVariants: rows(['Channel, aux, bus, DCA, matrix, main', EVERY_STRIP]) },
	'set-scribble-light': { docVariants: rows(['On/off, toggle', [...EVERY_STRIP, 'Channel, toggle']]) },
	'set-scribble-light-color': { docVariants: rows(['Any strip', EVERY_STRIP]) },
	'set-auto-source-switch': { docVariants: rows(['On/off, toggle', ['Channel', 'Aux', 'Channel, toggle']]) },
	'set-main-alt': { docVariants: rows(['Main/alt, toggle', ['Channel', 'Aux', 'Channel, toggle']]) },
	'set-delay': {
		docVariants: rows(['Channel', ['Channel', 'Channel, toggle']], ['Bus, matrix, main', ['Bus', 'Matrix', 'Main']]),
	},
	'set-delay-amount': { docVariants: rows(['Bus, matrix, main', ['Bus', 'Matrix', 'Main']]) },
	'set-gate-on': { docVariants: rows(['On/off, toggle', ['Channel', 'Channel, toggle']]) },
	'set-eq-on': { docVariants: rows(['On/off, toggle', [...EQ_STRIPS, 'Channel, toggle']]) },
	'set-dynamics-on': { docVariants: rows(['On/off, toggle', [...EQ_STRIPS, 'Channel, toggle']]) },
	'set-eq-band': {
		docVariants: rows(['Channel or aux', ['Channel', 'Aux']], ['Bus, matrix, main', ['Bus', 'Matrix', 'Main']]),
	},
	// The generator presses the pre insert; the post insert row stays for a person.
	'set-insert-on': { docVariants: rows(['Pre insert', [...EQ_STRIPS, 'Channel, toggle']]) },
	'talkback-destination': {
		docVariants: rows(['Bus, matrix, main', ['Bus', 'Matrix', 'Main']], ['Toggle', ['Bus, toggle']]),
		intent: (o) => [getTalkbackAssignCommand(text(o.tb), text(o.dest))].filter((p) => p !== undefined),
	},
	'talkback-on': { docVariants: rows(['On/off', ['']]), intent: talkback(ConfigurationCommands.TalkbackOn) },
	'set-solo-mute': { docVariants: rows(['On/off, toggle', ['', 'Toggle']]), intent: fixed(Solo.mute) },
	'main-alt-switch': { docVariants: rows(['Main, Alt', ['']]), intent: fixed(IO.altSwitch) },
	matrix_direct_in_level_on: { docVariants: rows(['On/off, toggle', ['Matrix', 'Matrix, toggle']]) },

	'send-osc': {
		options: (s) => ({ path: fader(s), type: 'float', value: '-12' }),
		docVariants: { '': 'Float' },
		intent: pathOption,
	},
	'read-osc-value': { options: (s) => ({ path: fader(s) }), skip: 'sends no Set; only its variable shows a result' },
	'set-osc-value': { options: (s) => ({ path: fader(s), value: -12 }), intent: pathOption },
	'adjust-osc-value': { options: (s) => ({ path: fader(s), delta: 6 }), intent: pathOption },
	'undo-osc-adjust': { options: (s) => ({ path: fader(s) }), intent: pathOption },
	'store-osc-value': { options: (s) => ({ path: fader(s) }), intent: pathOption },
	'restore-osc-value': { options: (s) => ({ path: fader(s) }), intent: pathOption },

	'playback-action': { skip: 'needs a USB stick with a file' },
	'record-action': { skip: 'leaves a recording file on the USB stick that the snapshot cannot delete' },

	'card-action': { skip: NEEDS_CARD },
	'open-session': { skip: NEEDS_CARD },
	'name-session': { skip: NEEDS_CARD },
	'set-position': { skip: NEEDS_CARD },
	'add-marker': { skip: 'leaves a marker that the snapshot cannot delete' },
	'edit-marker': { skip: NEEDS_CARD },
	'goto-marker': { skip: NEEDS_CARD },
	'delete-session': { destructive: 'deletes recorded audio' },
	'delete-marker': { destructive: 'deletes a marker' },
	'format-card': { destructive: 'erases the SD card' },

	'recall-scene-by-name': { destructive: 'recalling a scene replaces the whole console state' },
	'recall-scene-by-number': { destructive: 'recalling a scene replaces the whole console state' },
	'send-library-action': { destructive: 'can recall scenes' },
	'save-now': { destructive: 'saves the test state to console memory' },
	'set-gpio-mode': {
		options: (s) => ({ gpio: s.gpio }),
		intent: (o) => [ControlCommands.GpioMode(Number(o.gpio))],
	},
	'set-gpio-state': {
		options: (s) => ({ sel: s.gpio }),
		docVariants: rows(['On/off, toggle', ['', 'Toggle']]),
		intent: (o) => [ControlCommands.GpioState(Number(o.sel))],
	},
	'set-repeat': { intent: fixed(Player.repeat) },
	'set-link': { intent: fixed(WLive.sdLink) },
	'set-auto-input': { intent: fixed(WLive.autoIn) },
	'set-auto-stop': { intent: fixed(WLive.autoStop) },
	'set-auto-play': { intent: fixed(WLive.autoPlay) },
	'set-auto-record': { intent: fixed(WLive.autoRecord) },
	'set-solo-dim': { intent: fixed(Solo.dim) },
	'set-solo-mono': { intent: fixed(Solo.mono) },
	'set-solo-swap': { intent: fixed(Solo.swap) },
	'set-monitor-level': { intent: monitor(ConfigurationCommands.MonitorLevel) },
	'set-monitor-source-level': { intent: monitor(ConfigurationCommands.MonitorSourceLevel) },
	'set-monitor-pfl-dim': { intent: monitor(ConfigurationCommands.MonitorPflDim) },
	'talkback-mode': { intent: talkback(ConfigurationCommands.TalkbackMode) },
	'talkback-monitor-dim': { intent: talkback(ConfigurationCommands.TalkbackMonitorDim) },
	'talkback-bus-dim': { intent: talkback(ConfigurationCommands.TalkbackBusDim) },
	'talkback-individual-levels': { intent: talkback(ConfigurationCommands.TalkbackIndividual) },
	'set-source-name': sourceParam('name'),
	'set-source-colour': sourceParam('col'),
	'set-source-icon': sourceParam('icon'),
	'set-source-tags': sourceParam('tags'),
	'copy-source-names': { skip: 'writes onto real input sources; the Sandbox names one source only' },
	'copy-strip-settings': {
		skip: 'needs a second Sandbox strip of the same kind; the node data Set it sends is unconfirmed on a console',
	},
	'route-outputs': { skip: 'routes real outputs; the Sandbox names no output' },
	'set-send-tap': {
		docVariants: rows(
			[
				'Channel or aux to bus or matrix',
				['Channel to bus', 'Channel to matrix', 'Aux to bus', 'Aux to matrix', 'Channel and aux to bus'],
			],
			[
				'Other sends (pre switch)',
				['Channel to main', 'Aux to main', 'Bus to matrix', 'Bus to main', 'Main to matrix'],
			],
		),
	},
	'set-sof': { intent: fixed(Desk.sendsOnFader) },
	'set-selected': { intent: fixed(Desk.selectedIndex) },
	'set-light-intensities': { skip: FREE_TEXT_VALUES },
	'fx-tap-tempo': { skip: 'needs a time-based FX model loaded' },
}

/** Actions someone has checked for the Live Run, besides those with an override. */
const REVIEWED = new Set([
	...['set-main-connection', 'set-alt-connection', 'set-auto-source-switch', 'set-main-alt', 'set-scribble-light'],
	...['set-scribble-light-color', 'set-name', 'set-icon', 'set-gain', 'store-gain', 'restore-gain', 'delta-gain'],
	...['undo-delta-gain', 'set-mute', 'set-fader', 'store-fader', 'restore-fader', 'fader-delta', 'undo-fader-delta'],
	...['set-panorama', 'store-panorama', 'restore-panorama', 'panorama-delta', 'undo-panorama', 'set-delay'],
	...['set-delay-amount', 'set-gate-on', 'set-eq-on', 'set-eq-band', 'delta-eq-band', 'set-dynamics-on'],
	...['set-send-fader', 'store-send-fader', 'restore-send-fader', 'delta-send-fader', 'undo-send-fader'],
	...['set-send-mute', 'set-send-panorama', 'store-send-panorama', 'restore-send-panorama', 'delta-send-panorama'],
	...['undo-send-panorama', 'set-insert-on', 'send-osc', 'read-osc-value', 'set-osc-value', 'adjust-osc-value'],
	...['undo-osc-adjust', 'store-osc-value', 'restore-osc-value', 'set-channel-filter-model', 'set-channel-eq-type'],
	...['set-channel-process-order', 'matrix_direct_in_level_on', 'matrix_direct_in_input', 'matrix_direct_in_invert'],
	...['matrix_direct_in_delta_fader', 'matrix_direct_in_undo_delta_fader', 'matrix_direct_in_recall_fader'],
	...['matrix_direct_in_set_fader', 'matrix_direct_in_store_fader', 'set-repeat', 'talkback-destination'],
	...['set-solo', 'clear-solo', 'set-link', 'set-auto-input', 'set-auto-stop', 'set-auto-play', 'set-auto-record'],
	...['set-solo-mute', 'set-solo-dim', 'set-solo-mono', 'set-solo-swap', 'set-monitor-source-level'],
	...['set-monitor-pfl-dim', 'set-monitor-level', 'talkback-on', 'talkback-mode', 'talkback-monitor-dim'],
	...['talkback-bus-dim', 'talkback-individual-levels', 'set-sof', 'set-selected', 'main-alt-switch'],
	...['set-send-pan-link', 'set-send-pre-always-on'],
])

/** An action added to the module after these tables were written is skipped until someone reviews it, since it might be destructive. */
export function overrideOf(actionId: string): Override {
	const override = OVERRIDES[actionId]
	if (override || REVIEWED.has(actionId)) return override ?? {}
	return { skip: 'not reviewed for the Live Run yet; see live/src/overrides.ts' }
}
