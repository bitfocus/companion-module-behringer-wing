import type { CompanionActionDefinitions } from '@companion-module/base'
import type { ActionSchema, InstanceBaseExt } from '../types.js'
import { Player, Recorder } from '../commands/usbplayer.js'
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

export type UsbPlayerActionSchemas = {
	[UsbPlayerActionId.PlaybackAction]: ActionSchema<{ action: string }>
	[UsbPlayerActionId.SetRepeat]: ActionSchema<{ repeat: boolean }>
	[UsbPlayerActionId.RecordAction]: ActionSchema<{ action: string }>
}

export function createUsbPlayerActions(
	self: InstanceBaseExt<WingConfig>,
): CompanionActionDefinitions<UsbPlayerActionSchemas> {
	const send = self.connection!.sendCommand.bind(self.connection)

	const actions: CompanionActionDefinitions<UsbPlayerActionSchemas> = {
		[UsbPlayerActionId.PlaybackAction]: setter(send, {
			name: 'USB: Playback Action',
			description: 'Control the transport of the USB player.',
			options: [GetDropdown('Action', 'action', getUsbPlayerActionChoices())],
			path: () => Player.action,
			value: str('action'),
		}),
		[UsbPlayerActionId.SetRepeat]: {
			name: 'USB: Set Repeat',
			description: 'Enable the repeat functionality of the USB player',
			options: [GetCheckbox('Repeat', 'repeat', false, 'Enable or disable repeat functionality')],
			callback: async (event) => {
				const repeat = getNumberWithVariables(event, 'repeat')
				const cmd = Player.repeat
				await send(cmd, repeat == 1 ? 1 : 0)
			},
		},
		[UsbPlayerActionId.RecordAction]: setter(send, {
			name: 'USB: Record Action',
			description: 'Control the transport of the USB recorder.',
			options: [GetDropdown('Action', 'action', getUsbRecorderActionChoices())],
			path: () => Recorder.action,
			value: str('action'),
		}),
	}

	return actions
}
