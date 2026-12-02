import type { CompanionActionDefinitions } from '@companion-module/base'
import { GetDropdown } from '../choices/common.js'
import { getChannelProcessOrderChoices, getFilterModelOptions } from '../choices/channel.js'
import { ChannelCommands as Commands } from '../commands/channel.js'
import * as ActionUtil from './utils.js'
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

	const actions: { [id in ChannelActions]: CompanionActionWithCallback | undefined } = {
		[ChannelActions.SetChannelFilterModel]: {
			name: 'Set Channel Filter Model',
			description: 'Set the filter model for a channel.',
			options: [
				GetDropdown('Channel', 'channel', state.namedChoices.channels),
				GetDropdown('Filter', 'filter', getFilterModelOptions()),
			],
			callback: async (event) => {
				const channel = ActionUtil.getStringWithVariables(event, 'channel')
				const filter = ActionUtil.getStringWithVariables(event, 'filter')
				const cmd = Commands.FilterModel(ActionUtil.getNodeNumberFromID(channel))
				await send(cmd, filter)
			},
		},
		[ChannelActions.SetChannelEqType]: {
			name: 'Set Channel EQ Model',
			description: 'Set the EQ model for a channel.',
			options: [
				GetDropdown('Channel', 'channel', state.namedChoices.channels),
				GetDropdown('EQ Model', 'model', EqModelChoice),
			],
			callback: async (event) => {
				const channel = ActionUtil.getStringWithVariables(event, 'channel')
				const model = ActionUtil.getStringWithVariables(event, 'model')
				const cmd = Commands.EqModel(ActionUtil.getNodeNumberFromID(channel))
				await send(cmd, model)
			},
		},
		[ChannelActions.SetChannelProcessOrder]: {
			name: 'Set Channel Process Order',
			description: 'Set the process order of EQ, gate, dynamics and insert of a channel.',
			options: [
				GetDropdown('Channel', 'channel', state.namedChoices.channels),
				GetDropdown('Order', 'order', getChannelProcessOrderChoices()),
			],
			callback: async (event) => {
				const channel = ActionUtil.getStringWithVariables(event, 'channel')
				const order = ActionUtil.getStringWithVariables(event, 'order')
				const cmd = Commands.ProcessOrder(ActionUtil.getNodeNumberFromID(channel))
				await send(cmd, order)
			},
		},
	}

	return actions
}
