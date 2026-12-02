import type { CompanionActionDefinitions, CompanionActionInfo } from '@companion-module/base'
import { GetDropdown } from '../choices/common.js'
import { getChannelProcessOrderChoices, getFilterModelOptions } from '../choices/channel.js'
import { ChannelCommands as Commands } from '../commands/channel.js'
import * as ActionUtil from './utils.js'
import { setter, str } from './factories.js'
import type { CompanionActionWithCallback } from './common.js'
import { EqModelChoice } from '../choices/eq.js'
import type { InstanceBaseExt } from '../types.js'
import type { WingConfig } from '../config.js'

export enum ChannelActions {
	SetChannelFilterModel = 'set-channel-filter-model',
	SetChannelEqType = 'set-channel-eq-type',
	SetChannelProcessOrder = 'set-channel-process-order',
}

export function createChannelActions(self: InstanceBaseExt<WingConfig>): CompanionActionDefinitions {
	const send = self.connection!.sendCommand.bind(self.connection)
	const state = self.stateHandler?.state
	if (!state) throw new Error('State handler or state is not available')

	const channel = (event: CompanionActionInfo): number => ActionUtil.getNodeNumberFromID(str('channel')(event))

	const actions: { [id in ChannelActions]: CompanionActionWithCallback | undefined } = {
		[ChannelActions.SetChannelFilterModel]: setter(send, {
			name: 'Set Channel Filter Model',
			description: 'Set the filter model for a channel.',
			options: [
				GetDropdown('Channel', 'channel', state.namedChoices.channels),
				GetDropdown('Filter', 'filter', getFilterModelOptions()),
			],
			path: (event) => Commands.FilterModel(channel(event)),
			value: str('filter'),
		}),
		[ChannelActions.SetChannelEqType]: setter(send, {
			name: 'Set Channel EQ Model',
			description: 'Set the EQ model for a channel.',
			options: [
				GetDropdown('Channel', 'channel', state.namedChoices.channels),
				GetDropdown('EQ Model', 'model', EqModelChoice),
			],
			path: (event) => Commands.EqModel(channel(event)),
			value: str('model'),
		}),
		[ChannelActions.SetChannelProcessOrder]: setter(send, {
			name: 'Set Channel Process Order',
			description: 'Set the process order of EQ, gate, dynamics and insert of a channel.',
			options: [
				GetDropdown('Channel', 'channel', state.namedChoices.channels),
				GetDropdown('Order', 'order', getChannelProcessOrderChoices()),
			],
			path: (event) => Commands.ProcessOrder(channel(event)),
			value: str('order'),
		}),
	}

	return actions
}
