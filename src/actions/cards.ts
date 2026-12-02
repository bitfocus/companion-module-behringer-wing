import type { CompanionActionDefinitions } from '@companion-module/base'
import type { CompanionActionWithCallback } from './common.js'
import { CardsCommands as Commands } from '../commands/cards.js'
import type { InstanceBaseExt } from '../types.js'
import { Fixed } from '../commands/fixed.js'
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

export function createCardsActions(self: InstanceBaseExt<WingConfig>): CompanionActionDefinitions {
	const send = self.connection!.sendCommand.bind(self.connection)
	const card = num('card')
	const cardField = () => GetDropdown('Card', 'card', getCardsChoices())

	const actions: { [id in CardsActionId]: CompanionActionWithCallback | undefined } = {
		[CardsActionId.SetLink]: setter(send, {
			name: 'WLive: Set Link',
			description: 'Set whether the USB cards should be linked or unlinked.',
			options: [GetDropdown('Link', 'link', getCardsLinkChoices())],
			path: () => Fixed.wliveSDLink,
			value: str('link'),
		}),
		[CardsActionId.SetAutoInput]: setter(send, {
			name: 'WLive: Set Auto Input',
			description: 'Set which cards should be used for auto input selection.',
			options: [GetDropdown('Selection', 'selection', getCardsAutoInChoices())],
			path: () => Fixed.wliveAutoIn,
			value: str('selection'),
		}),
		[CardsActionId.SetAutoStop]: setter(send, {
			name: 'WLive: Set Auto Stop',
			description: 'Set input actions on stop',
			options: [GetDropdown('Selection', 'selection', getCardsAutoRoutingChoices())],
			path: () => Fixed.wliveAutoStop,
			value: str('selection'),
		}),
		[CardsActionId.SetAutoPlay]: setter(send, {
			name: 'WLive: Set Auto Play',
			description: 'Set input actions on play',
			options: [GetDropdown('Selection', 'selection', getCardsAutoRoutingChoices())],
			path: () => Fixed.wliveAutoPlay,
			value: str('selection'),
		}),
		[CardsActionId.SetAutoRecord]: setter(send, {
			name: 'WLive: Set Auto Record',
			description: 'Set input actions on record',
			options: [GetDropdown('Selection', 'selection', getCardsAutoRoutingChoices())],
			path: () => Fixed.wliveAutoRecord,
			value: str('selection'),
		}),
		[CardsActionId.CardAction]: setter(send, {
			name: 'WLive: Card Action',
			description: 'Start, stop, pause or record on a card.',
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
				const position = num('position')(event)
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
