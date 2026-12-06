import type { CompanionActionDefinitions } from '@companion-module/base'
import { CardsCommands as Commands, WLive } from '../commands/cards.js'
import type { ActionSchema, InstanceBaseExt } from '../types.js'
import type { WingConfig } from '../config.js'
import {
	getCardsLinkChoices,
	getCardsAutoInChoices,
	getCardsAutoRoutingChoices,
	getCardsActionChoices,
	getCardsChoices,
} from '../choices/cards.js'
import { GetDropdown, GetNumberField, getTextField } from '../choices/common.js'
import { num, setter, str } from './factories.js'
import { getNumberWithVariables } from './utils.js'

export enum CardsActionId {
	SetLink = 'set-link',
	SetAutoInput = 'set-auto-input',
	SetAutoStop = 'set-auto-stop',
	SetAutoPlay = 'set-auto-play',
	SetAutoRecord = 'set-auto-record',
	CardAction = 'card-action',
	OpenSession = 'open-session',
	DeleteSession = 'delete-session',
	NameSession = 'name-session',
	SetPosition = 'set-position',
	AddMarker = 'add-marker',
	EditMarker = 'edit-marker',
	GotoMarker = 'goto-marker',
	DeleteMarker = 'delete-marker',
	FormatCard = 'format-card',
}

type Card = { card: string }

export type CardsActionSchemas = {
	[CardsActionId.SetLink]: ActionSchema<{ link: string }>
	[CardsActionId.SetAutoInput]: ActionSchema<{ selection: string }>
	[CardsActionId.SetAutoStop]: ActionSchema<{ selection: string }>
	[CardsActionId.SetAutoPlay]: ActionSchema<{ selection: string }>
	[CardsActionId.SetAutoRecord]: ActionSchema<{ selection: string }>
	[CardsActionId.CardAction]: ActionSchema<Card & { action: string }>
	[CardsActionId.OpenSession]: ActionSchema<Card & { session: number }>
	[CardsActionId.DeleteSession]: ActionSchema<Card & { session: number }>
	[CardsActionId.NameSession]: ActionSchema<Card & { name: string }>
	[CardsActionId.SetPosition]: ActionSchema<Card & { position: number }>
	[CardsActionId.AddMarker]: ActionSchema<Card>
	[CardsActionId.EditMarker]: ActionSchema<Card & { marker: number }>
	[CardsActionId.GotoMarker]: ActionSchema<Card & { marker: number }>
	[CardsActionId.DeleteMarker]: ActionSchema<Card & { marker: number }>
	[CardsActionId.FormatCard]: ActionSchema<Card>
}

export function createCardsActions(self: InstanceBaseExt<WingConfig>): CompanionActionDefinitions<CardsActionSchemas> {
	const send = self.connection!.sendCommand.bind(self.connection)
	const card = num<Partial<Card>>('card')
	const cardField = () => GetDropdown('Card', 'card', getCardsChoices())

	const actions: CompanionActionDefinitions<CardsActionSchemas> = {
		[CardsActionId.SetLink]: setter(send, {
			name: 'WLive: Set Link',
			description: 'Set the link state of the USB cards.',
			options: [GetDropdown('Link', 'link', getCardsLinkChoices())],
			path: () => WLive.sdLink,
			value: str('link'),
		}),
		[CardsActionId.SetAutoInput]: setter(send, {
			name: 'WLive: Set Auto Input',
			description: 'Set which cards should be used for auto input selection.',
			options: [GetDropdown('Selection', 'selection', getCardsAutoInChoices())],
			path: () => WLive.autoIn,
			value: str('selection'),
		}),
		[CardsActionId.SetAutoStop]: setter(send, {
			name: 'WLive: Set Auto Stop',
			description: 'Set input actions on stop',
			options: [GetDropdown('Selection', 'selection', getCardsAutoRoutingChoices())],
			path: () => WLive.autoStop,
			value: str('selection'),
		}),
		[CardsActionId.SetAutoPlay]: setter(send, {
			name: 'WLive: Set Auto Play',
			description: 'Set input actions on play',
			options: [GetDropdown('Selection', 'selection', getCardsAutoRoutingChoices())],
			path: () => WLive.autoPlay,
			value: str('selection'),
		}),
		[CardsActionId.SetAutoRecord]: setter(send, {
			name: 'WLive: Set Auto Record',
			description: 'Set input actions on record',
			options: [GetDropdown('Selection', 'selection', getCardsAutoRoutingChoices())],
			path: () => WLive.autoRecord,
			value: str('selection'),
		}),
		[CardsActionId.CardAction]: setter(send, {
			name: 'WLive: Card Action',
			description: 'Control the transport of a card.',
			options: [cardField(), GetDropdown('Action', 'action', getCardsActionChoices())],
			path: (event) => Commands.WLiveCardControl(card(event)),
			value: str('action'),
		}),
		[CardsActionId.OpenSession]: setter(send, {
			name: 'WLive: Open Session',
			description: 'Open a session on a card.',
			options: [cardField(), GetNumberField('Session Number', 'session', 1, 100, 1, 1)],
			path: (event) => Commands.WLiveCardOpenSession(card(event)),
			value: num('session'),
		}),
		[CardsActionId.DeleteSession]: setter(send, {
			name: 'WLive: Delete Session',
			description: 'Delete a session on a card.',
			options: [cardField(), GetNumberField('Session Number', 'session', 1, 100, 1, 1)],
			path: (event) => Commands.WLiveCardDeleteSession(card(event)),
			value: num('session'),
		}),
		[CardsActionId.NameSession]: setter(send, {
			name: 'WLive: Name Session',
			description: 'Name the current session on a card.',
			options: [
				cardField(),
				getTextField('Session Name', 'name', '', 'The name to set for the current session on the card.'),
			],
			path: (event) => Commands.WLiveCardNameSession(card(event)),
			value: str('name'),
		}),
		[CardsActionId.SetPosition]: {
			name: 'WLive: Set Position',
			description: 'Set the position of a recording on a card.',
			options: [cardField(), GetNumberField('Position (ms)', 'position', 0, 36000000, 1, 0)],
			callback: async (event) => {
				const index = card(event)
				const position = getNumberWithVariables(event, 'position')
				await send(Commands.WLiveCardTime(index), position, true)
				await send(Commands.WLiveCardGotoMarker(index), 101)
			},
		},
		[CardsActionId.AddMarker]: setter(send, {
			name: 'WLive: Add Marker',
			description: 'Add a marker to a recording on a card.',
			options: [cardField()],
			path: (event) => Commands.WLiveCardSetMarker(card(event)),
			value: () => 1,
		}),
		[CardsActionId.EditMarker]: setter(send, {
			name: 'WLive: Edit Marker',
			description: 'Edit a marker in a recording on a card. Sets the marker number to the current position.',
			options: [cardField(), GetNumberField('Marker Number', 'marker', 1, 100, 1, 1)],
			path: (event) => Commands.WLiveCardEditMarker(card(event)),
			value: num('marker'),
		}),
		[CardsActionId.GotoMarker]: setter(send, {
			name: 'WLive: Goto Marker',
			description: 'Go to a marker in a recording on a card.',
			options: [cardField(), GetNumberField('Marker Number', 'marker', 1, 100, 1, 1)],
			path: (event) => Commands.WLiveCardGotoMarker(card(event)),
			value: num('marker'),
		}),
		[CardsActionId.DeleteMarker]: setter(send, {
			name: 'WLive: Delete Marker',
			description: 'Delete a marker from a recording on a card.',
			options: [cardField(), GetNumberField('Marker Number', 'marker', 1, 100, 1, 1)],
			path: (event) => Commands.WLiveCardDeleteMarker(card(event)),
			value: num('marker'),
		}),
		[CardsActionId.FormatCard]: setter(send, {
			name: 'WLive: Format Card',
			description: 'Format (delete all contents) of a card.',
			options: [cardField()],
			path: (event) => Commands.WLiveCardFormat(card(event)),
			value: () => 1,
		}),
	}

	return actions
}
