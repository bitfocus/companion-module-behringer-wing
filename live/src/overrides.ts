// Everything the generator cannot infer from the definitions and the schema, in one place: risk tiers, fixed options,
// preconditions the tool does not set up, and the variant names the console verification table already uses.

import type { CompanionOptionValues } from '@companion-module/base'
import type { Sandbox } from './sandbox.ts'

export type Tier = 'safe' | 'disruptive' | 'never'

export interface Override {
	tier?: Tier
	/** Why the tier is not safe. */
	reason?: string
	options?: (sandbox: Sandbox) => CompanionOptionValues
	/** The case is listed but never pressed. */
	skip?: string
	/** Generated variant text → the text of an existing row in the verification table that means exactly the same. */
	docVariants?: Record<string, string>
}

const MONITORING = 'global monitoring: changes what the operator hears'
const TALKBACK = 'talkback configuration'
const WLIVE = 'WLive card configuration'
const SURFACE = 'changes what the surface shows the operator'
const NEEDS_CARD = 'needs an SD card with sessions in the WLive card'
const FREE_TEXT_VALUES = 'free-text values with no override yet'

const fader = (sandbox: Sandbox): string => `${sandbox.strips[0]}/fdr`

const OVERRIDES: Record<string, Override> = {
	'set-mute': { docVariants: { Channel: 'Channel, mute/unmute' } },
	'set-send-mute': { docVariants: { 'Channel to bus': 'Channel or aux to bus, mute/unmute' } },

	'set-solo': { tier: 'disruptive', reason: MONITORING },
	'clear-solo': { tier: 'disruptive', reason: 'sets solo on every strip, far outside the Sandbox' },

	'send-osc': { options: (s) => ({ path: fader(s), type: 'float', value: '-12' }), docVariants: { '': 'Float' } },
	'read-osc-value': { options: (s) => ({ path: fader(s) }), skip: 'sends no Set; only its variable shows a result' },
	'set-osc-value': { options: (s) => ({ path: fader(s), value: -12 }) },
	'adjust-osc-value': { options: (s) => ({ path: fader(s), delta: 6 }) },
	'undo-osc-adjust': { options: (s) => ({ path: fader(s) }) },
	'store-osc-value': { options: (s) => ({ path: fader(s) }) },
	'restore-osc-value': { options: (s) => ({ path: fader(s) }) },

	'playback-action': { tier: 'disruptive', reason: 'plays audio', skip: 'needs a USB stick with a file' },
	'record-action': { tier: 'disruptive', reason: 'records to USB and leaves a file', skip: 'needs a USB stick' },

	'set-link': { tier: 'disruptive', reason: WLIVE },
	'set-auto-input': { tier: 'disruptive', reason: WLIVE },
	'set-auto-stop': { tier: 'disruptive', reason: WLIVE },
	'set-auto-play': { tier: 'disruptive', reason: WLIVE },
	'set-auto-record': { tier: 'disruptive', reason: WLIVE },
	'card-action': { tier: 'disruptive', reason: 'starts or stops the card', skip: NEEDS_CARD },
	'open-session': { tier: 'disruptive', reason: 'loads a session', skip: NEEDS_CARD },
	'name-session': { tier: 'disruptive', reason: 'renames a session', skip: NEEDS_CARD },
	'set-position': { tier: 'disruptive', reason: 'moves playback', skip: NEEDS_CARD },
	'add-marker': { tier: 'disruptive', reason: 'adds a marker it cannot delete', skip: NEEDS_CARD },
	'edit-marker': { tier: 'disruptive', reason: 'changes a marker', skip: NEEDS_CARD },
	'goto-marker': { tier: 'disruptive', reason: 'moves playback', skip: NEEDS_CARD },
	'delete-session': { tier: 'never', reason: 'deletes recorded audio' },
	'delete-marker': { tier: 'never', reason: 'deletes a marker' },
	'format-card': { tier: 'never', reason: 'erases the SD card' },

	'set-solo-mute': { tier: 'disruptive', reason: MONITORING },
	'set-solo-dim': { tier: 'disruptive', reason: MONITORING },
	'set-solo-mono': { tier: 'disruptive', reason: MONITORING },
	'set-solo-swap': { tier: 'disruptive', reason: MONITORING },
	'set-monitor-source-level': { tier: 'disruptive', reason: 'monitor level: sudden loudness' },
	'set-monitor-pfl-dim': { tier: 'disruptive', reason: MONITORING },
	'set-monitor-level': { tier: 'disruptive', reason: 'monitor level: sudden loudness' },
	'talkback-on': { tier: 'disruptive', reason: 'opens the talkback mic' },
	'talkback-mode': { tier: 'disruptive', reason: TALKBACK },
	'talkback-monitor-dim': { tier: 'disruptive', reason: TALKBACK },
	'talkback-bus-dim': { tier: 'disruptive', reason: TALKBACK },
	'talkback-individual-levels': { tier: 'disruptive', reason: TALKBACK },

	'recall-scene-by-name': { tier: 'never', reason: 'replaces the whole console state' },
	'recall-scene-by-number': { tier: 'never', reason: 'replaces the whole console state' },
	'send-library-action': { tier: 'never', reason: 'can recall scenes' },
	'save-now': { tier: 'never', reason: 'saves the test state to console memory' },
	'set-gpio-mode': { tier: 'disruptive', reason: 'GPIO drives external hardware', options: (s) => ({ gpio: s.gpio }) },
	'set-gpio-state': { tier: 'disruptive', reason: 'GPIO drives external hardware', options: (s) => ({ sel: s.gpio }) },
	'set-sof': { tier: 'disruptive', reason: SURFACE },
	'set-selected': { tier: 'disruptive', reason: SURFACE },
	'set-light-intensities': { tier: 'disruptive', reason: 'surface brightness', skip: FREE_TEXT_VALUES },
	'main-alt-swtich': { tier: 'disruptive', reason: 'switches every strip with an alt source at once' },
	'fx-tap-tempo': {
		tier: 'disruptive',
		reason: 'FX slot outside the strips',
		skip: 'needs a time-based FX model loaded',
	},
}

/** An action missing here is safe; one the table has never seen is not, see `tierOf`. */
const KNOWN_SAFE = new Set([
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
])

export function overrideOf(actionId: string): Override {
	return OVERRIDES[actionId] ?? {}
}

/** An action added to the module after this table was written counts as disruptive until someone tiers it. */
export function tierOf(actionId: string): { tier: Tier; reason?: string } {
	const override = OVERRIDES[actionId]
	if (override?.tier) return { tier: override.tier, reason: override.reason }
	if (KNOWN_SAFE.has(actionId)) return { tier: 'safe' }
	return { tier: 'disruptive', reason: 'not in the tier table yet' }
}
