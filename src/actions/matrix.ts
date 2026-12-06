import type { CompanionActionDefinitions } from '@companion-module/base'
import type { ActionSchema, InstanceBaseExt } from '../types.js'
import type { WingConfig } from '../config.js'
import { getMatrixDirectInInputs } from '../choices/matrix.js'
import {
	GetDropdown,
	GetMuteDropdown,
	GetOnOffToggleDropdown,
	GetFaderInputField,
	GetFaderDeltaInputField,
} from '../choices/common.js'
import type { FadeOptions } from '../choices/fades.js'
import { faderLevel, num, numericFamily, setter, str, stripParam } from './factories.js'

export enum MatrixActions {
	MatrixDirectInOn = 'matrix_direct_in_level_on',
	MatrixDirectInInput = 'matrix_direct_in_input',
	MatrixDirectInInvert = 'matrix_direct_in_invert',
	MatrixDirectInDeltaFader = 'matrix_direct_in_delta_fader',
	MatrixDirectInUndoDeltaFader = 'matrix_direct_in_undo_delta_fader',
	MatrixDirectInRecallFader = 'matrix_direct_in_recall_fader',
	MatrixDirectInSetFader = 'matrix_direct_in_set_fader',
	MatrixDirectInStoreFader = 'matrix_direct_in_store_fader',
}

type Sel = { sel: string }

export type MatrixActionSchemas = {
	[MatrixActions.MatrixDirectInOn]: ActionSchema<Sel & { mute: string }>
	[MatrixActions.MatrixDirectInInput]: ActionSchema<Sel & { source: string }>
	[MatrixActions.MatrixDirectInInvert]: ActionSchema<Sel & { invert: string }>
	[MatrixActions.MatrixDirectInDeltaFader]: ActionSchema<Sel & { delta: number } & FadeOptions>
	[MatrixActions.MatrixDirectInUndoDeltaFader]: ActionSchema<Sel & FadeOptions>
	[MatrixActions.MatrixDirectInRecallFader]: ActionSchema<Sel & FadeOptions>
	[MatrixActions.MatrixDirectInSetFader]: ActionSchema<Sel & { level: number | string } & FadeOptions>
	[MatrixActions.MatrixDirectInStoreFader]: ActionSchema<Sel>
}

export function createMatrixActions(
	self: InstanceBaseExt<WingConfig>,
): CompanionActionDefinitions<MatrixActionSchemas> {
	const send = self.connection!.sendCommand.bind(self.connection)
	const ensureLoaded = self.stateHandler!.ensureLoaded.bind(self.stateHandler)
	const state = self.stateHandler?.state
	if (!state) throw new Error('State handler or state is not available')
	const transitions = self.transitions

	const selection = GetDropdown('Selection', 'sel', state.namedChoices.matrices)

	const level = numericFamily<Sel, { level: number | string }, { delta: number }>(
		{ state, transitions, ensureLoaded, logger: self.logger },
		{
			text: {
				set: { name: 'Set Direct Input Level', description: 'Set the level of a direct input on a matrix' },
				store: { name: 'Store Direct Input Level', description: 'Store the fader level of a direct input on a matrix' },
				restore: { name: 'Recall Direct Input Level', description: 'Recall the level of a direct input on a matrix' },
				delta: { name: 'Adjust Direct Input Level', description: 'Adjust the level of a direct input on a matrix' },
				undo: {
					name: 'Undo Direct Input Level Adjustment',
					description: 'Undo the previous level adjustment of a direct input on a matrix',
				},
			},
			targetOptions: [selection],
			optionsToMonitorForSubscribe: ['sel'],
			path: stripParam('directInputLevel', self.logger, 'sel'),
			valueId: 'level',
			setFields: GetFaderInputField('level'),
			deltaFields: GetFaderDeltaInputField('delta', 'Adjust'),
			deltaOptionId: 'delta',
			mapLinearToDb: true,
			floor: -90,
			clamp: faderLevel,
			learn: false,
			restoreSubscribes: true,
		},
	)

	const actions: CompanionActionDefinitions<MatrixActionSchemas> = {
		[MatrixActions.MatrixDirectInOn]: setter(send, {
			name: 'Set Direct Input Mute',
			description: 'Set the on-state of the direct input on a matrix',
			options: [selection, GetMuteDropdown('mute', 'Mute', true)],
			path: stripParam('directInputOn', self.logger, 'sel'),
			value: num('mute'),
		}),
		[MatrixActions.MatrixDirectInInput]: setter(send, {
			name: 'Set Direct Input Source',
			description: 'Set the source of a direct input on a matrix',
			options: [selection, GetDropdown('Source', 'source', getMatrixDirectInInputs())],
			path: stripParam('directInputSource', self.logger, 'sel'),
			value: str('source'),
		}),
		[MatrixActions.MatrixDirectInInvert]: setter(send, {
			name: 'Invert Direct Input',
			description: 'Invert the polarity of a direct input on a matrix',
			options: [selection, GetOnOffToggleDropdown('invert', 'Invert', true)],
			path: stripParam('directInputInvert', self.logger, 'sel'),
			value: num('invert'),
		}),
		[MatrixActions.MatrixDirectInDeltaFader]: level.delta,
		[MatrixActions.MatrixDirectInUndoDeltaFader]: level.undo,
		[MatrixActions.MatrixDirectInRecallFader]: level.restore,
		[MatrixActions.MatrixDirectInSetFader]: level.set,
		[MatrixActions.MatrixDirectInStoreFader]: level.store,
	}
	return actions
}
