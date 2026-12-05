import type { CompanionActionDefinitions } from '@companion-module/base'
import type { CompanionActionWithCallback } from './common.js'
import type { InstanceBaseExt } from '../types.js'
import { IO } from '../commands/io.js'
import type { WingConfig } from '../config.js'
import { getIdLabelPair } from '../choices/utils.js'
import { num, setter } from './factories.js'
import { GetDropdown } from '../choices/common.js'

export enum IoActionId {
	MainAltSwitch = 'main-alt-switch',
}

export function createIoActions(self: InstanceBaseExt<WingConfig>): CompanionActionDefinitions {
	const send = self.connection!.sendCommand.bind(self.connection)

	const actions: { [id in IoActionId]: CompanionActionWithCallback | undefined } = {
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
