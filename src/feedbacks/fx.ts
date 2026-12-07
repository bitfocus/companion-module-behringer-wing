import type { CompanionFeedbackDefinitions } from '@companion-module/base'
import { combineRgb } from '@companion-module/base'
import type { FeedbackSchema } from '../types.js'
import type { DeskContext } from '../desk-context.js'
import { FxCommands } from '../commands/fx.js'
import { fxSlotDropdown } from '../actions/fx.js'
import * as ActionUtil from '../actions/utils.js'
import { DELAY_TIME_RANGES, type TapTempo } from '../handlers/tap-tempo.js'
import { StateUtil } from '../state/index.js'
import { createFeedback, FeedbackId, getFeedbackContext } from './utils.js'

type FxSlot = { fx: string }
type FxTarget = { fx: number; modelPath: string; timePath: string }

export type FxFeedbackSchemas = {
	[FeedbackId.FxTempo]: FeedbackSchema<'boolean', FxSlot>
}

/**
 * FX Tempo keeps a timer running per FX slot while a feedback shows it; removing the feedback or moving it to another slot releases it.
 */
export function createFxFeedbacks(
	desk: DeskContext,
	tapTempo: TapTempo,
): CompanionFeedbackDefinitions<FxFeedbackSchemas> {
	const ctx = getFeedbackContext(desk)
	const { state } = ctx
	const slotOf = (event: ActionUtil.WithOptions<Partial<FxSlot>>) => ActionUtil.getNumberWithVariables(event, 'fx')

	const tempo = createFeedback<Partial<FxSlot>, FxTarget>(ctx, {
		type: 'boolean',
		name: 'FX Tempo',
		description: 'Blink in the tempo of the delay time of an FX slot',
		options: [fxSlotDropdown()],
		defaultStyle: { bgcolor: combineRgb(255, 255, 0), color: combineRgb(0, 0, 0) },
		resolve: (event) => {
			const fx = slotOf(event)
			const modelPath = FxCommands.Model(fx)
			const timePath = FxCommands.Time(fx)
			return { paths: [modelPath, timePath], target: { fx, modelPath, timePath } }
		},
		callback: (event, { fx, modelPath, timePath }) => {
			if (event.previousOptions) {
				const previous = slotOf({ ...event, options: event.previousOptions })
				if (previous !== fx) tapTempo.release(previous, event.id)
			}
			const model = StateUtil.getStringFromState(modelPath, state)
			const hasDelay = model !== undefined && DELAY_TIME_RANGES.has(model)
			const time = hasDelay ? StateUtil.getNumberFromState(timePath, state) : undefined
			return tapTempo.isOn(fx, event.id, time)
		},
	})

	return {
		[FeedbackId.FxTempo]: {
			...tempo,
			unsubscribe: async (event, context) => {
				await tempo.unsubscribe?.(event, context)
				tapTempo.release(slotOf(event), event.id)
			},
		},
	}
}
