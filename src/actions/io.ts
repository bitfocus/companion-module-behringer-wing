import type { CompanionActionDefinitions } from '@companion-module/base'
import type { CompanionActionWithCallback } from './common.js'
import type { InstanceBaseExt } from '../types.js'
import type { WingConfig } from '../config.js'
import { IoCommands } from '../commands/io.js'
import { getIdLabelPair } from '../choices/utils.js'
import { num, setter } from './factories.js'
import { GetDropdown } from '../choices/common.js'

export enum IoActionId {
	MainAltSwitch = 'main-alt-swtich',
}

export function createIoActions(self: InstanceBaseExt<WingConfig>): CompanionActionDefinitions {
	const send = self.connection!.sendCommand.bind(self.connection)

	const actions: { [id in IoActionId]: CompanionActionWithCallback | undefined } = {
		[IoActionId.MainAltSwitch]: setter(send, {
			name: 'Set Main/Alt Switch',
			description: 'Sets the desk to use the configured main/alt input sources.',
			options: [
				GetDropdown('Selection', 'sel', [
					getIdLabelPair('1', 'Alt'),
					getIdLabelPair('0', 'Main'),
					getIdLabelPair('-1', 'Toggle'),
				]),
			],
			path: () => IoCommands.MainAltSwitch(),
			value: num('sel'),
		}),
	}
	return actions
}
