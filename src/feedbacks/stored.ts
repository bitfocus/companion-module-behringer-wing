import type { CompanionFeedbackDefinitions } from '@companion-module/base'
import { combineRgb } from '@companion-module/base'
import type { FeedbackSchema, InstanceBaseExt } from '../types.js'
import type { WingConfig } from '../config.js'
import { GetDropdown, getTextField } from '../choices/common.js'
import { getIdLabelPair } from '../choices/utils.js'
import * as ActionUtil from '../actions/utils.js'
import { resolveSel } from '../paths/index.js'
import { StateUtil } from '../state/index.js'
import { levelsEqual } from './common.js'
import { sameNumber } from './osc.js'
import { createFeedback, FeedbackId, getFeedbackContext, type Resolved } from './utils.js'

type ChangedSinceStored = { parameter: string; sel: string; input: string; path: string }

export type StoredFeedbackSchemas = {
	[FeedbackId.ChangedSinceStored]: FeedbackSchema<'boolean', ChangedSinceStored>
}

export function createStoredFeedbacks(
	self: InstanceBaseExt<WingConfig>,
): CompanionFeedbackDefinitions<StoredFeedbackSchemas> {
	const ctx = getFeedbackContext(self)
	const { state } = ctx

	const inputs = [...state.namedChoices.channels, ...state.namedChoices.auxes]
	const strips = [
		...state.namedChoices.channels,
		...state.namedChoices.auxes,
		...state.namedChoices.busses,
		...state.namedChoices.matrices,
		...state.namedChoices.mains,
		...state.namedChoices.dcas,
	]

	// Must be the key the matching Store action saves under
	const resolveStored = (
		event: ActionUtil.WithOptions<Partial<ChangedSinceStored>>,
	): Resolved<{ path: string; osc: boolean }> => {
		const stripPath = (option: 'sel' | 'input', param: 'fader' | 'gain', label: string) => {
			const sel = ActionUtil.getStringWithVariables(event, option)
			const path = resolveSel(sel, param)
			return path
				? { paths: [path], target: { path, osc: false } }
				: { warning: `Changed Since Stored: "${sel}" has no ${label}` }
		}
		const parameter = ActionUtil.getStringWithVariables(event, 'parameter')
		switch (parameter) {
			case 'fader':
				return stripPath('sel', 'fader', 'level')
			case 'gain':
				return stripPath('input', 'gain', 'gain')
			case 'osc': {
				const { path, warning } = ActionUtil.getOscPath(event)
				return warning ? { warning } : { paths: [path], target: { path, osc: true } }
			}
			default:
				return { warning: `Changed Since Stored: unknown parameter "${parameter}"` }
		}
	}

	return {
		[FeedbackId.ChangedSinceStored]: createFeedback(ctx, {
			type: 'boolean',
			name: 'Changed Since Stored',
			description: 'React when a value has moved away from what a Store action saved for it',
			options: [
				{
					...GetDropdown(
						'Parameter',
						'parameter',
						[getIdLabelPair('fader', 'Level'), getIdLabelPair('gain', 'Gain'), getIdLabelPair('osc', 'OSC Value')],
						'fader',
					),
					disableAutoExpression: true,
				},
				{ ...GetDropdown('Selection', 'sel', strips), isVisibleExpression: `$(options:parameter) == 'fader'` },
				{ ...GetDropdown('Selection', 'input', inputs), isVisibleExpression: `$(options:parameter) == 'gain'` },
				{
					...getTextField('Path', 'path', '', 'A console path, e.g. /ch/1/fdr, as used by Store OSC Value.'),
					isVisibleExpression: `$(options:parameter) == 'osc'`,
				},
			],
			defaultStyle: { bgcolor: combineRgb(255, 128, 0), color: combineRgb(0, 0, 0) },
			resolve: resolveStored,
			callback: (_event, { path, osc }) => {
				const stored = state.peekPressValue(path)
				if (stored === undefined) return false
				// Store OSC Value reads only numeric arguments; the strip Stores also parse text
				if (osc) {
					const live = StateUtil.getOscValue(path, state).number
					return live !== undefined && !sameNumber(live, stored)
				}
				const live = StateUtil.getNumberFromState(path, state)
				return live !== undefined && !levelsEqual(live, stored)
			},
		}),
	}
}
