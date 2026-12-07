import { createModuleLogger } from '@companion-module/base'
import type { CompanionActionDefinitions } from '@companion-module/base'
import type { ActionSchema } from '../types.js'
import type { DeskContext } from '../desk-context.js'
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
import { getNumberWithVariables, getStringWithVariables, type WithOptions } from './utils.js'

const logger = createModuleLogger('Actions')

export enum SourceSettingsActionId {
	SetSourceName = 'set-source-name',
	SetSourceColour = 'set-source-colour',
	SetSourceIcon = 'set-source-icon',
	SetSourceTags = 'set-source-tags',
}

type Source = { group: string; source: number }

export type SourceSettingsActionSchemas = {
	[SourceSettingsActionId.SetSourceName]: ActionSchema<Source & { name: string }>
	[SourceSettingsActionId.SetSourceColour]: ActionSchema<Source & { colour: string }>
	[SourceSettingsActionId.SetSourceIcon]: ActionSchema<Source & { icon: string }>
	[SourceSettingsActionId.SetSourceTags]: ActionSchema<Source & { tags: string }>
}

export function createSourceSettingsActions(
	desk: DeskContext,
): CompanionActionDefinitions<SourceSettingsActionSchemas> {
	const send = desk.send
	const sizes = sourceGroupSizes(desk.model)
	const groupChoices = getSourceGroupChoices().filter((choice) => String(choice.id) in sizes)
	const maxSize = Math.max(...Object.values(sizes))

	const target = [
		GetDropdown('Group', 'group', groupChoices, 'A'),
		GetNumberField('Source', 'source', 1, maxSize, 1, 1),
	]

	const sourcePath = (actionName: string, param: string) => (event: WithOptions<Partial<Source>>) => {
		const group = getStringWithVariables(event, 'group')
		const source = getNumberWithVariables(event, 'source')
		const size = sizes[group]
		if (size === undefined || !Number.isInteger(source) || source < 1 || source > size) {
			logger.warn(`${actionName} skipped: ${group || 'no group'} has no source ${source}`)
			return undefined
		}
		return IO.sourceParam(group, source, param)
	}

	const actions: CompanionActionDefinitions<SourceSettingsActionSchemas> = {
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
			value: (event) => getNumberWithVariables(event, 'colour') - 1,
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
