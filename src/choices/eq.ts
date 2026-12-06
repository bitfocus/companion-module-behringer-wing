import type { DropdownChoice, SomeCompanionActionInputField } from '@companion-module/base'
import { getIdLabelPair } from '../choices/utils.js'
import { GetNumberField } from './common.js'

export const EqTypes = {
	Standard: { id: 'STD', label: 'Standard EQ' },
	SoulAnalog: { id: 'SOUL', label: 'Soul Analog EQ' },
	Even88: { id: 'E88', label: 'Even 88-Formant EQ' },
	Even84: { id: 'E84', label: 'Even 84 EQ' },
	FocusriteISA: { id: 'F110', label: 'Focusrite ISA 110 EQ' },
	PulsarP1: { id: 'PULSAR', label: 'Pulsar P1a/M5 EQ' },
	Mach: { id: 'MACH4', label: 'Mach EQ4' },
}

export const EqModelChoice: DropdownChoice[] = [
	getIdLabelPair(EqTypes.Standard.id, EqTypes.Standard.label),
	getIdLabelPair(EqTypes.SoulAnalog.id, EqTypes.SoulAnalog.label),
	getIdLabelPair(EqTypes.Even88.id, EqTypes.Even88.label),
	getIdLabelPair(EqTypes.Even84.id, EqTypes.Even84.label),
	getIdLabelPair(EqTypes.FocusriteISA.id, EqTypes.FocusriteISA.label),
	getIdLabelPair(EqTypes.PulsarP1.id, EqTypes.PulsarP1.label),
	getIdLabelPair(EqTypes.Mach.id, EqTypes.Mach.label),
]

/** The bands of the WING EQ model; channels and auxes have four parametric bands, the other strips six */
export const EqBandChoices: DropdownChoice[] = [
	getIdLabelPair('l', 'Low'),
	getIdLabelPair('1', '1'),
	getIdLabelPair('2', '2'),
	getIdLabelPair('3', '3'),
	getIdLabelPair('4', '4'),
	getIdLabelPair('5', '5 (bus, matrix, main)'),
	getIdLabelPair('6', '6 (bus, matrix, main)'),
	getIdLabelPair('h', 'High'),
]

export type EqBandParameter = 'gain' | 'frequency' | 'q'

export const EqBandParameterChoices: DropdownChoice[] = [
	getIdLabelPair('gain', 'Gain'),
	getIdLabelPair('frequency', 'Frequency'),
	getIdLabelPair('q', 'Q'),
]

export const EqBandRanges: Record<EqBandParameter, { min: number; max: number }> = {
	gain: { min: -15, max: 15 },
	frequency: { min: 20, max: 20000 },
	q: { min: 0.44, max: 10 },
}

function visibleFor(parameterId: string, parameter: EqBandParameter): string {
	return `$(options:${parameterId}) == "${parameter}"`
}

/**
 * One number field per band parameter, each shown only while that parameter is selected.
 * @param parameterId id of the parameter dropdown the fields follow
 */
export function EqBandValueFields(parameterId: string): SomeCompanionActionInputField<EqBandParameter>[] {
	return [
		{ ...GetNumberField('Gain (dB)', 'gain', -15, 15, 0.1, 0), isVisibleExpression: visibleFor(parameterId, 'gain') },
		{
			...GetNumberField('Frequency (Hz)', 'frequency', 20, 20000, 1, 1000),
			isVisibleExpression: visibleFor(parameterId, 'frequency'),
		},
		{ ...GetNumberField('Q', 'q', 0.44, 10, 0.01, 1), isVisibleExpression: visibleFor(parameterId, 'q') },
	]
}

/**
 * Adjustment fields per band parameter; frequency moves in octaves so a step changes the sound alike across the range.
 * @param parameterId id of the parameter dropdown the fields follow
 */
export function EqBandDeltaFields(parameterId: string): SomeCompanionActionInputField<EqBandParameter>[] {
	return [
		{ ...GetNumberField('Gain (dB)', 'gain', -30, 30, 0.1, 1), isVisibleExpression: visibleFor(parameterId, 'gain') },
		{
			...GetNumberField('Frequency (octaves)', 'frequency', -10, 10, 0.01, 0.1),
			isVisibleExpression: visibleFor(parameterId, 'frequency'),
		},
		{ ...GetNumberField('Q', 'q', -10, 10, 0.01, 0.1), isVisibleExpression: visibleFor(parameterId, 'q') },
	]
}
