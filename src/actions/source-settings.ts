import type { CompanionActionDefinitions, CompanionActionInfo } from '@companion-module/base'
import type { CompanionActionWithCallback } from './common.js'
import type { InstanceBaseExt } from '../types.js'
import type { WingConfig } from '../config.js'
import { IO } from '../commands/io.js'
import {
	GetDropdown,
	GetNumberField,
	getIconChoices,
	getSourceColourChoices,
	getSourceGroupChoices,
	getTextField,
} from '../choices/common.js'
import { sourceGroupSizes } from './copy-source-names.js'
import { num, setter, str } from './factories.js'
import { getNumberWithVariables, getStringWithVariables } from './utils.js'

export enum SourceSettingsActionId {
	SetSourceName = 'set-source-name',
	SetSourceColour = 'set-source-colour',
	SetSourceIcon = 'set-source-icon',
	SetSourceTags = 'set-source-tags',
}

export function createSourceSettingsActions(self: InstanceBaseExt<WingConfig>): CompanionActionDefinitions {
	const send = self.connection!.sendCommand.bind(self.connection)
	const logger = self.logger
	const sizes = sourceGroupSizes(self.model)
	const groupChoices = getSourceGroupChoices().filter((choice) => String(choice.id) in sizes)
	const maxSize = Math.max(...Object.values(sizes))

	const target = [
		GetDropdown('Group', 'group', groupChoices, 'A'),
		GetNumberField('Source', 'source', 1, maxSize, 1, 1),
	]

	const sourcePath = (actionName: string, param: string) => (event: CompanionActionInfo) => {
		const group = getStringWithVariables(event, 'group')
		const source = getNumberWithVariables(event, 'source')
		const size = sizes[group]
		if (size === undefined || !Number.isInteger(source) || source < 1 || source > size) {
			logger?.warn(`${actionName} skipped: ${group || 'no group'} has no source ${source}`)
			return undefined
		}
		return IO.sourceParam(group, source, param)
	}

	const actions: { [id in SourceSettingsActionId]: CompanionActionWithCallback } = {
		[SourceSettingsActionId.SetSourceName]: setter(send, {
			name: 'Set Source Name',
			description: 'Set the name of an input source.',
			options: [...target, getTextField('Name', 'name')],
			path: sourcePath('Set Source Name', 'name'),
			value: str('name'),
		}),
		[SourceSettingsActionId.SetSourceColour]: setter(send, {
			name: 'Set Source Colour',
			description: 'Set the colour of an input source.',
			options: [...target, GetDropdown('Colour', 'colour', getSourceColourChoices(), '1')],
			path: sourcePath('Set Source Colour', 'col'),
			// The console's colour int counts from 0 while its text and the choices count from 1.
			value: (event) => num('colour')(event) - 1,
		}),
		[SourceSettingsActionId.SetSourceIcon]: setter(send, {
			name: 'Set Source Icon',
			description: 'Set the icon of an input source.',
			options: [...target, GetDropdown('Icon', 'icon', getIconChoices(), '0')],
			path: sourcePath('Set Source Icon', 'icon'),
			value: num('icon'),
		}),
		[SourceSettingsActionId.SetSourceTags]: setter(send, {
			name: 'Set Source Tags',
			description: 'Set the tags of an input source.',
			options: [...target, getTextField('Tags', 'tags')],
			path: sourcePath('Set Source Tags', 'tags'),
			value: str('tags'),
		}),
	}
	return actions
}
