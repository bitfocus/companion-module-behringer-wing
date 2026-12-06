import type { CompanionActionDefinitions } from '@companion-module/base'
import type { ActionSchema, InstanceBaseExt } from '../types.js'
import { IO } from '../commands/io.js'
import type { WingConfig } from '../config.js'
import { getIdLabelPair } from '../choices/utils.js'
import { num, setter } from './factories.js'
import { GetDropdown } from '../choices/common.js'

export enum IoActionId {
	MainAltSwitch = 'main-alt-switch',
}

export type IoActionSchemas = {
	[IoActionId.MainAltSwitch]: ActionSchema<{ sel: string }>
}

export function createIoActions(self: InstanceBaseExt<WingConfig>): CompanionActionDefinitions<IoActionSchemas> {
	const send = self.connection!.sendCommand.bind(self.connection)

	const actions: CompanionActionDefinitions<IoActionSchemas> = {
		[IoActionId.MainAltSwitch]: setter(send, {
			name: 'Set Global Main/Alt',
			description: 'Set the console-wide switch between the main and alt inputs.',
			options: [
				GetDropdown('Selection', 'sel', [
					getIdLabelPair('1', 'Alt'),
					getIdLabelPair('0', 'Main'),
					getIdLabelPair('-1', 'Toggle'),
				]),
			],
			path: () => IO.altSwitch,
			value: num('sel'),
		}),
	}
	return actions
}
