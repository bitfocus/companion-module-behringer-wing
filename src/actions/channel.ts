import type { CompanionActionDefinitions } from '@companion-module/base'
import { GetDropdown } from '../choices/common.js'
import { getChannelProcessOrderChoices, getFilterModelOptions } from '../choices/channel.js'
import { setter, str, stripParam } from './factories.js'
import { EqModelChoice } from '../choices/eq.js'
import type { ActionSchema, InstanceBaseExt } from '../types.js'
import type { WingConfig } from '../config.js'

export enum ChannelActions {
	SetChannelFilterModel = 'set-channel-filter-model',
	SetChannelEqType = 'set-channel-eq-type',
	SetChannelProcessOrder = 'set-channel-process-order',
}

export type ChannelActionSchemas = {
	[ChannelActions.SetChannelFilterModel]: ActionSchema<{ channel: string; filter: string }>
	[ChannelActions.SetChannelEqType]: ActionSchema<{ channel: string; model: string }>
	[ChannelActions.SetChannelProcessOrder]: ActionSchema<{ channel: string; order: string }>
}

export function createChannelActions(
	self: InstanceBaseExt<WingConfig>,
): CompanionActionDefinitions<ChannelActionSchemas> {
	const send = self.connection!.sendCommand.bind(self.connection)
	const state = self.stateHandler?.state
	if (!state) throw new Error('State handler or state is not available')

	const actions: CompanionActionDefinitions<ChannelActionSchemas> = {
		[ChannelActions.SetChannelFilterModel]: setter(send, {
			name: 'Set Channel Filter Model',
			description: 'Set the filter model for a channel.',
			options: [
				GetDropdown('Channel', 'channel', state.namedChoices.channels),
				GetDropdown('Filter', 'filter', getFilterModelOptions()),
			],
			path: stripParam('filterModel', self.logger, 'channel'),
			value: str('filter'),
		}),
		[ChannelActions.SetChannelEqType]: setter(send, {
			name: 'Set Channel EQ Model',
			description: 'Set the EQ model for a channel.',
			options: [
				GetDropdown('Channel', 'channel', state.namedChoices.channels),
				GetDropdown('EQ Model', 'model', EqModelChoice),
			],
			path: stripParam('eqModel', self.logger, 'channel'),
			value: str('model'),
		}),
		[ChannelActions.SetChannelProcessOrder]: setter(send, {
			name: 'Set Channel Process Order',
			description: 'Set the process order of EQ, gate, dynamics and insert of a channel.',
			options: [
				GetDropdown('Channel', 'channel', state.namedChoices.channels),
				GetDropdown('Order', 'order', getChannelProcessOrderChoices()),
			],
			path: stripParam('processOrder', self.logger, 'channel'),
			value: str('order'),
		}),
	}

	return actions
}
