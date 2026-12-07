import type {
	CompanionInputFieldDropdown,
	CompanionInputFieldMultiDropdown,
	CompanionInputFieldStaticText,
	DropdownChoice,
} from '@companion-module/base'
import { GetChoiceIdDescription, GetDropdown } from '../choices/common.js'

type SendChoices = Record<'channels' | 'auxes' | 'busses' | 'mains' | 'matrices', DropdownChoice[]>

const MainSendNote = 'Main sources can only send to Matrices.'

/** An expression may give a comma-separated text, which Companion rejects without `allowInvalidValues`. */
function getSendSourcesDropdown(sources: DropdownChoice[]): CompanionInputFieldMultiDropdown<'src'> {
	return {
		type: 'multidropdown',
		label: 'From',
		id: 'src',
		choices: sources,
		default: sources.length > 0 ? [sources[0].id] : [],
		minSelection: 1,
		sortSelection: true,
		allowInvalidValues: true,
		expressionDescription: `A list, or a text such as "/ch/1,/ch/2". ${GetChoiceIdDescription(sources)}`,
	}
}

export function getSendFields(choices: SendChoices): {
	single: [CompanionInputFieldDropdown<'src'>, CompanionInputFieldDropdown<'dest'>, CompanionInputFieldStaticText]
	multi: [CompanionInputFieldMultiDropdown<'src'>, CompanionInputFieldDropdown<'dest'>, CompanionInputFieldStaticText]
	panSingle: [CompanionInputFieldDropdown<'src'>, CompanionInputFieldDropdown<'dest'>]
	panMulti: [CompanionInputFieldMultiDropdown<'src'>, CompanionInputFieldDropdown<'dest'>]
} {
	const sources = [...choices.channels, ...choices.auxes, ...choices.busses, ...choices.mains]
	const destination = GetDropdown(
		'To',
		'dest',
		[...choices.busses, ...choices.mains, ...choices.matrices],
		undefined,
		MainSendNote,
	)
	const note: CompanionInputFieldStaticText = {
		type: 'static-text',
		id: 'send_dest_note',
		label: '',
		value: MainSendNote,
	}
	const panSources = [...choices.channels, ...choices.auxes]
	const panDestination = GetDropdown('To', 'dest', [...choices.busses, ...choices.matrices])
	return {
		single: [GetDropdown('From', 'src', sources), destination, note],
		multi: [getSendSourcesDropdown(sources), destination, note],
		panSingle: [GetDropdown('From', 'src', panSources), panDestination],
		panMulti: [getSendSourcesDropdown(panSources), panDestination],
	}
}
