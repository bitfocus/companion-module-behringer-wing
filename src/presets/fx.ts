import { combineRgb } from '@companion-module/base'
import type { WingPresetsContext } from './types.js'
import { FX_SLOTS, FxActionId } from '../actions/fx.js'
import { FeedbackId } from '../feedbacks/index.js'

/**
 * Adds one tap tempo preset per FX slot: pressing taps the tempo, and the button blinks in the slot's delay time.
 */
export function createFxPresets(context: WingPresetsContext): void {
	const presetIds: string[] = []

	for (let fx = 1; fx <= FX_SLOTS; fx++) {
		const id = `fx${fx}-tap-tempo`
		presetIds.push(id)
		context.definitions[id] = {
			type: 'simple',
			name: `Tap Tempo FX ${fx}`,
			style: {
				text: `TAP FX ${fx}`,
				size: 'auto',
				color: combineRgb(255, 255, 255),
				bgcolor: combineRgb(0, 0, 0),
			},
			steps: [{ down: [{ actionId: FxActionId.TapTempo, options: { fx: `${fx}` } }], up: [] }],
			feedbacks: [
				{
					feedbackId: FeedbackId.FxTempo,
					options: { fx: `${fx}` },
					style: { color: combineRgb(0, 0, 0), bgcolor: combineRgb(255, 255, 0) },
				},
			],
		}
	}

	context.sections.push({
		id: 'fx',
		name: 'FX',
		definitions: [{ id: 'fx-tap-tempo', type: 'simple', name: 'Tap Tempo', presets: presetIds }],
	})
}
