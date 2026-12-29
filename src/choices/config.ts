import type { CompanionInputFieldDropdown, DropdownChoice } from '@companion-module/base'
import { GetDropdown } from './common.js'
import { getIdLabelPair } from './utils.js'

export function getMonitorOptions(): DropdownChoice[] {
	return [getIdLabelPair('1', 'Monitor 1'), getIdLabelPair('2', 'Monitor 2')]
}

/** The monitor whose level the WING Rack takes over the network. The level of Monitor 1 (Phones) is a knob on the console. */
export const SPEAKER_MONITOR = 2

/** Only the monitors whose level can be set. Any other value is passed on, so the action can report it. */
export function getSettableMonitorDropdown(): CompanionInputFieldDropdown<'mon'> {
	const speakers = getIdLabelPair(String(SPEAKER_MONITOR), `Monitor ${SPEAKER_MONITOR} (Speakers)`)
	return { ...GetDropdown('Monitor', 'mon', [speakers]), allowInvalidValues: true }
}

export function getTalkbackOptions(): DropdownChoice[] {
	return [getIdLabelPair('A', 'Talkback A'), getIdLabelPair('B', 'Talkback B')]
}

export function getTalkbackModeOptions(): DropdownChoice[] {
	return [getIdLabelPair('AUTO', 'Automatic'), getIdLabelPair('PUSH', 'Push'), getIdLabelPair('LATCH', 'Latch')]
}

export function getTalkbackIndividualOptions(): DropdownChoice[] {
	return [getIdLabelPair('1', 'Individual'), getIdLabelPair('0', 'Linked')]
}
