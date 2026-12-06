import type { CompanionInputFieldDropdown, CompanionInputFieldNumber } from '@companion-module/base'
import type { Easing } from '../easings.js'

export type FadeOptions = { fadeDuration: number; fadeAlgorithm: Easing.algorithm; fadeType: Easing.curve }

export type FadeFields = [
	CompanionInputFieldNumber<'fadeDuration'>,
	CompanionInputFieldDropdown<'fadeAlgorithm'>,
	CompanionInputFieldDropdown<'fadeType'>,
]

export const FadeDurationChoice = (isVisibleExpression?: string): FadeFields => [
	{
		type: 'number',
		label: 'Fade Duration (ms)',
		id: 'fadeDuration',
		default: 0,
		min: 0,
		step: 10,
		max: 60000,
		disableAutoExpression: true,
		tooltip:
			'Set the desired duration of the transition in milliseconds. Be aware that the minimal temporal resolution is defined by the Fader Update Rate setting of the module.',
		isVisibleExpression: isVisibleExpression,
	},
	{
		type: 'dropdown',
		label: 'Algorithm',
		id: 'fadeAlgorithm',
		default: 'linear',
		disableAutoExpression: true,
		choices: [
			{ id: 'linear', label: 'Linear' },
			{ id: 'quadratic', label: 'Quadratic' },
			{ id: 'cubic', label: 'Cubic' },
			{ id: 'quartic', label: 'Quartic' },
			{ id: 'quintic', label: 'Quintic' },
			{ id: 'sinusoidal', label: 'Sinusoidal' },
			{ id: 'exponential', label: 'Exponential' },
			{ id: 'circular', label: 'Circular' },
			{ id: 'elastic', label: 'Elastic' },
			{ id: 'back', label: 'Back' },
			{ id: 'bounce', label: 'Bounce' },
		],
		isVisibleExpression: `$(options:fadeDuration) > 0 && (${isVisibleExpression ?? 'true'})`,
		tooltip: 'Select the algorithm with which the fade is performed.',
	},
	{
		type: 'dropdown',
		label: 'Fade type',
		id: 'fadeType',
		default: 'ease-in-out',
		choices: [
			{ id: 'ease-in', label: 'Ease-In' },
			{ id: 'ease-out', label: 'Ease-Out' },
			{ id: 'ease-in-out', label: 'Ease-In-Out' },
		],
		isVisibleExpression: `$(options:fadeDuration) > 0 && $(options:fadeAlgorithm) != 'linear' && (${isVisibleExpression ?? 'true'})`,
		tooltip: 'Select how to ease your algorithm. Easing avoids abrupt changes in value',
	},
]
