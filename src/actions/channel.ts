import type { CompanionActionDefinitions } from '@companion-module/base'
import { GetDropdown } from '../choices/common.js'
import { getChannelProcessOrderChoices, getFilterModelOptions } from '../choices/channel.js'
import { setter, str, stripParam } from './factories.js'
import { EqModelChoice } from '../choices/eq.js'
import type { ActionSchema } from '../types.js'
import type { DeskContext } from '../desk-context.js'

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

export function createChannelActions(desk: DeskContext): CompanionActionDefinitions<ChannelActionSchemas> {
	const send = desk.send
	const namedChoices = desk.state.namedChoices

	const actions: CompanionActionDefinitions<ChannelActionSchemas> = {
		[ChannelActions.SetChannelFilterModel]: setter(send, {
			name: 'Set Channel Filter Model',
			description: 'Set the filter model for a channel.',
			options: [
				GetDropdown('Channel', 'channel', namedChoices.channels),
				GetDropdown('Filter', 'filter', getFilterModelOptions()),
			],
			path: stripParam('filterModel', desk.logger, 'channel'),
			value: str('filter'),
		}),
		[ChannelActions.SetChannelEqType]: setter(send, {
			name: 'Set Channel EQ Model',
			description: 'Set the EQ model for a channel.',
			options: [
				GetDropdown('Channel', 'channel', namedChoices.channels),
				GetDropdown('EQ Model', 'model', EqModelChoice),
			],
			path: stripParam('eqModel', desk.logger, 'channel'),
			value: str('model'),
		}),
		[ChannelActions.SetChannelProcessOrder]: setter(send, {
			name: 'Set Channel Process Order',
			description: 'Set the process order of EQ, gate, dynamics and insert of a channel.',
			options: [
				GetDropdown('Channel', 'channel', namedChoices.channels),
				GetDropdown('Order', 'order', getChannelProcessOrderChoices()),
			],
			path: stripParam('processOrder', desk.logger, 'channel'),
			value: str('order'),
		}),
	}

	return actions
}
