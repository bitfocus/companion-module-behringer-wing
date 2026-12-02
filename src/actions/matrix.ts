import type { CompanionActionDefinitions, CompanionActionInfo } from '@companion-module/base'
import type { CompanionActionWithCallback } from './common.js'
import { MatrixCommands as Commands } from '../commands/matrix.js'
import type { InstanceBaseExt } from '../types.js'
import type { WingConfig } from '../config.js'
import * as ActionUtil from './utils.js'
import { getMatrixDirectInInputs } from '../choices/matrix.js'
import {
	GetDropdown,
	GetMuteDropdown,
	GetOnOffToggleDropdown,
	GetFaderInputField,
	GetFaderDeltaInputField,
} from '../choices/common.js'
import { num, numericFamily, setter, str } from './factories.js'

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

export function createMatrixActions(self: InstanceBaseExt<WingConfig>): CompanionActionDefinitions {
	const send = self.connection!.sendCommand.bind(self.connection)
	const ensureLoaded = self.stateHandler!.ensureLoaded.bind(self.stateHandler)
	const state = self.stateHandler?.state
	if (!state) throw new Error('State handler or state is not available')
	const transitions = self.transitions

	const matrix = (event: CompanionActionInfo): number => ActionUtil.getNodeNumberFromID(str('sel')(event))
	const selection = GetDropdown('Selection', 'sel', state.namedChoices.matrices)

	const level = numericFamily(
		{ state, transitions, ensureLoaded },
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
			path: (event) => Commands.DirectInputLevel(matrix(event)),
			valueId: 'level',
			setFields: GetFaderInputField('level'),
			deltaFields: GetFaderDeltaInputField('delta', 'Adjust'),
			deltaOptionId: 'delta',
			mapLinearToDb: true,
			floor: -90,
			learn: false,
			restoreSubscribes: true,
		},
	)

	const actions: { [id in MatrixActions]: CompanionActionWithCallback | undefined } = {
		[MatrixActions.MatrixDirectInOn]: setter(send, {
			name: 'Set Direct Input Mute',
			description: 'Set or toggle the direct input on a matrix',
			options: [selection, GetMuteDropdown('mute', 'Mute', true)],
			path: (event) => Commands.DirectInputSwitch(matrix(event)),
			value: num('mute'),
		}),
		[MatrixActions.MatrixDirectInInput]: setter(send, {
			name: 'Set Direct Input Source',
			description: 'Set the source of a direct input on a matrix',
			options: [selection, GetDropdown('Source', 'source', getMatrixDirectInInputs())],
			path: (event) => Commands.DirectInputIn(matrix(event)),
			value: str('source'),
		}),
		[MatrixActions.MatrixDirectInInvert]: setter(send, {
			name: 'Invert Direct Input',
			description: 'Invert the polarity of a direct input on a matrix',
			options: [selection, GetOnOffToggleDropdown('invert', 'Invert', true)],
			path: (event) => Commands.DirectInputInvert(matrix(event)),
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
