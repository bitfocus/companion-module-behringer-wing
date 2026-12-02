import type { CompanionActionDefinitions } from '@companion-module/base'
import type { CompanionActionWithCallback } from './common.js'
import { UsbPlayerCommands as Commands } from '../commands/usbplayer.js'
import type { InstanceBaseExt } from '../types.js'
import type { WingConfig } from '../config.js'
import { getUsbPlayerActionChoices, getUsbRecorderActionChoices } from '../choices/usbplayer.js'
import { getNumberWithVariables } from './utils.js'
import { setter, str } from './factories.js'
import { GetCheckbox, GetDropdown } from '../choices/common.js'

export enum UsbPlayerActionId {
	PlaybackAction = 'playback-action',
	SetRepeat = 'set-repeat',
	RecordAction = 'record-action',
}

export function createUsbPlayerActions(self: InstanceBaseExt<WingConfig>): CompanionActionDefinitions {
	const send = self.connection!.sendCommand.bind(self.connection)

	const actions: { [id in UsbPlayerActionId]: CompanionActionWithCallback | undefined } = {
		[UsbPlayerActionId.PlaybackAction]: setter(send, {
			name: 'USB: Playback Action',
			description: 'Start, stop, pause, jump to previous or next in the USB player.',
			options: [GetDropdown('Action', 'action', getUsbPlayerActionChoices())],
			path: () => Commands.PlayerAction(),
			value: str('action'),
		}),
		[UsbPlayerActionId.SetRepeat]: {
			name: 'USB: Set Repeat',
			description: 'Enable the repeat functionality of the USB player',
			options: [GetCheckbox('Repeat', 'repeat', false, 'Enable or disable repeat functionality')],
			callback: async (event) => {
				const repeat = getNumberWithVariables(event, 'repeat')
				const cmd = Commands.PlayerRepeat()
				await send(cmd, repeat == 1 ? 1 : 0)
			},
		},
		[UsbPlayerActionId.RecordAction]: setter(send, {
			name: 'USB: Record Action',
			description: 'Start, stop, pause or create a new file in the USB recorder.',
			options: [GetDropdown('Action', 'action', getUsbRecorderActionChoices())],
			path: () => Commands.RecorderAction(),
			value: str('action'),
		}),
	}

	return actions
}
