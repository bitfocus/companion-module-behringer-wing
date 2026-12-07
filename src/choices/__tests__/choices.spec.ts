import { describe, expect, it } from 'vitest'
import type { DropdownChoice, SomeCompanionActionInputField } from '@companion-module/base'
import { createFakeInstance } from '../../__tests__/mock/instance.js'
import { createActions } from '../../actions/index.js'
import { stripPath } from '../../paths/index.js'
import { WingModel } from '../../models/types.js'
import {
	compareNumber,
	GetChoiceIdDescription,
	GetColorDropdown,
	getDelayModes,
	GetDropdown,
	GetFaderDeltaInputField,
	GetFaderInputField,
	GetGainSlider,
	getIconChoices,
	GetMuteDropdown,
	GetNumberComparator,
	GetOnOffToggleDropdown,
	GetPanoramaDeltaSlider,
	GetPanoramaSlider,
	getSourceGroupChoices,
	getTimeFormatChoices,
	NumberComparator,
} from '../common.js'
import { getSendFields } from '../../sends/fields.js'
import {
	getCardsActionChoices,
	getCardsAutoInChoices,
	getCardsAutoRoutingChoices,
	getCardsChoices,
	getCardsLinkChoices,
	getCardsStatusChoices,
} from '../cards.js'
import {
	getChannelProcessOrderChoices,
	getFilterModelOptions,
	getProcessOrderChoices,
	getSendModeChoices,
} from '../channel.js'
import {
	getMonitorOptions,
	getTalkbackIndividualOptions,
	getTalkbackModeOptions,
	getTalkbackOptions,
} from '../config.js'
import { getGpioModes, getGpios } from '../control.js'
import { EqModelChoice } from '../eq.js'
import { FaderBankChoice, LayerBankOptions } from '../faderbanks.js'
import { FadeDurationChoice } from '../fades.js'
import { getMatrixDirectInInputs } from '../matrix.js'
import { getUsbPlayerActionChoices, getUsbRecorderActionChoices } from '../usbplayer.js'

const choiceLists: [string, DropdownChoice[]][] = [
	['icons', getIconChoices()],
	['source groups', getSourceGroupChoices()],
	['time formats', getTimeFormatChoices()],
	['delay modes', getDelayModes()],
	['card links', getCardsLinkChoices()],
	['card auto-in', getCardsAutoInChoices()],
	['card auto-routing', getCardsAutoRoutingChoices()],
	['card actions', getCardsActionChoices()],
	['card status', getCardsStatusChoices()],
	['cards', getCardsChoices()],
	['filter models', getFilterModelOptions()],
	['send modes', getSendModeChoices()],
	['process order', getProcessOrderChoices()],
	['channel process order', getChannelProcessOrderChoices()],
	['monitors', getMonitorOptions()],
	['talkbacks', getTalkbackOptions()],
	['talkback modes', getTalkbackModeOptions()],
	['talkback individual', getTalkbackIndividualOptions()],
	['gpio modes', getGpioModes()],
	['eq models', EqModelChoice],
	['matrix direct inputs', getMatrixDirectInInputs()],
	['usb player actions', getUsbPlayerActionChoices()],
	['usb recorder actions', getUsbRecorderActionChoices()],
	...Object.entries(LayerBankOptions).map(([bank, cfg]): [string, DropdownChoice[]] => [
		`${bank} bank layers`,
		cfg.layers,
	]),
]

const fields: SomeCompanionActionInputField[] = [
	GetMuteDropdown('mute'),
	GetMuteDropdown('mute', undefined, false),
	GetOnOffToggleDropdown('on'),
	GetOnOffToggleDropdown('on', undefined, false),
	GetColorDropdown('color'),
	GetNumberComparator('cmp'),
	GetGainSlider('gain'),
	...GetPanoramaSlider('pan'),
	...GetPanoramaDeltaSlider('pan'),
	...GetFaderInputField('fdr'),
	...GetFaderDeltaInputField('fdr'),
	...getSendFields({
		channels: getSourceGroupChoices(),
		auxes: [],
		busses: [],
		mains: [],
		matrices: getSourceGroupChoices(),
	}).single,
	...FadeDurationChoice(),
	...FaderBankChoice,
]

describe('choice lists', () => {
	it.each(choiceLists)('%s have unique ids and a label for each', (_name, choices) => {
		const ids = choices.map((c) => c.id)
		expect(choices.length).toBeGreaterThan(0)
		expect(new Set(ids).size).toBe(ids.length)
		expect(choices.every((c) => String(c.label).length > 0)).toBe(true)
	})

	it.each([0, 2, 4])('getGpios(%i) lists that many GPIOs, numbered from 1', (n) => {
		expect(getGpios(n).map((c) => c.id)).toEqual(Array.from({ length: n }, (_, i) => `${i + 1}`))
	})
})

describe('option fields', () => {
	const dropdowns = fields.filter((f) => f.type === 'dropdown')
	const numbers = fields.filter((f) => f.type === 'number')

	it.each(dropdowns.map((f) => [f.id, f] as const))(
		'dropdown %s has unique ids and a default among them',
		(_id, field) => {
			const ids = field.choices.map((c) => c.id)
			expect(new Set(ids).size).toBe(ids.length)
			expect(ids).toContain(field.default)
		},
	)

	it.each(numbers.map((f) => [f.id, f] as const))('number %s has its default within min and max', (_id, field) => {
		expect(field.default).toBeGreaterThanOrEqual(field.min)
		expect(field.default).toBeLessThanOrEqual(field.max)
	})

	it('defaults the mute dropdown to toggle only when toggle is offered', () => {
		expect(GetMuteDropdown('m').default).toBe('-1')
		expect(GetMuteDropdown('m', undefined, false).default).toBe('1')
		expect(GetMuteDropdown('m', undefined, false).choices.map((c) => c.id)).not.toContain('-1')
	})

	it('describes the toggle choice in expression mode when it is offered', () => {
		expect(GetMuteDropdown('m').expressionDescription).toContain('-1 (Toggle)')
		expect(GetOnOffToggleDropdown('o').expressionDescription).toContain('-1 (Toggle)')
	})

	it('falls back to the first choice, or an empty dropdown without choices', () => {
		expect(
			GetDropdown('L', 'x', [
				{ id: 'a', label: 'A' },
				{ id: 'b', label: 'B' },
			]).default,
		).toBe('a')
		expect(GetDropdown('L', 'x', [])).toMatchObject({ default: '', choices: [] })
	})

	it('lets an expression give a padded strip id such as /ch/01 when every choice is a strip', () => {
		const strips = [
			{ id: '/ch/1', label: 'Ch 1' },
			{ id: '/bus/16', label: 'Bus 16' },
		]
		expect(GetDropdown('Selection', 'sel', strips).allowInvalidValues).toBe(true)
		expect(GetDropdown('Selection', 'sel', [...strips, { id: 'off', label: 'Off' }]).allowInvalidValues).toBeFalsy()
		expect(GetDropdown('L', 'x', [{ id: 'a', label: 'A' }]).allowInvalidValues).toBeFalsy()
	})

	it('hides the fade algorithm until a duration is set, combined with the caller condition', () => {
		const [, algorithm, type] = FadeDurationChoice('$(options:on) == 1')
		expect(algorithm.isVisibleExpression).toBe('$(options:fadeDuration) > 0 && ($(options:on) == 1)')
		expect(type.isVisibleExpression).toContain(`$(options:fadeAlgorithm) != 'linear'`)
	})

	it('caps the layer offset at the left bank maximum', () => {
		const offset = FaderBankChoice.find((f) => f.id === 'offset')
		expect(offset?.type === 'number' && offset.max).toBe(LayerBankOptions.left.maxOffset)
	})
})

describe('GetChoiceIdDescription', () => {
	const numbered = (prefix: string, from: number, to: number) =>
		Array.from({ length: to - from + 1 }, (_, i) => ({ id: `${prefix}${from + i}`, label: `L${from + i}` }))

	it.each([
		['collapses three or more consecutive ids into a range', numbered('/ch/', 1, 40), 'Valid values: /ch/1 to /ch/40'],
		['lists two consecutive ids with their labels', numbered('/ch/', 1, 2), 'Valid values: /ch/1 (L1), /ch/2 (L2)'],
		[
			'starts a new range when the prefix changes',
			[...numbered('/ch/', 1, 3), ...numbered('/aux/', 1, 3)],
			'Valid values: /ch/1 to /ch/3, /aux/1 to /aux/3',
		],
		[
			'lists non-numbered ids with their labels',
			[{ id: 'any', label: 'Any' }, ...numbered('/ch/', 1, 3)],
			'Valid values: any (Any), /ch/1 to /ch/3',
		],
		['breaks a range at a gap', [...numbered('', 1, 3), ...numbered('', 5, 7)], 'Valid values: 1 to 3, 5 to 7'],
	])('%s', (_name, choices, expected) => {
		expect(GetChoiceIdDescription(choices)).toBe(expected)
	})
})

describe('compareNumber', () => {
	it.each([
		[NumberComparator.Equal, 5, 5, true],
		[NumberComparator.Equal, 5, 4, false],
		[NumberComparator.NotEqual, 5, 4, true],
		[NumberComparator.GreaterThan, 5, 6, true],
		[NumberComparator.GreaterThan, 5, 5, false],
		[NumberComparator.GreaterThanEqual, 5, 5, true],
		[NumberComparator.LessThan, 5, 4, true],
		[NumberComparator.LessThanEqual, 5, 6, false],
	])('%s against target %d with current %d is %s', (cmp, target, current, expected) => {
		expect(compareNumber(target, cmp, current)).toBe(expected)
	})

	it('never matches a target that is not a number', () => {
		expect(compareNumber('abc', NumberComparator.NotEqual, 1)).toBe(false)
	})
})

describe('named strip choices', () => {
	function seeded() {
		const fake = createFakeInstance(WingModel.Full)
		fake.setDesk(stripPath({ kind: 'ch', index: 1 }, 'shownName'), 'Kick')
		fake.setDesk(stripPath({ kind: 'bus', index: 2 }, 'name'), 'Wedges')
		fake.setDesk(stripPath({ kind: 'dca', index: 3 }, 'name'), 'Band')
		fake.state.updateNames(fake.model)
		return fake
	}

	it('labels strips with their desk name when one is set', () => {
		const { state } = seeded()
		expect(state.namedChoices.channels[0]).toEqual({ id: '/ch/1', label: 'CH1 - Kick' })
		expect(state.namedChoices.busses[1]).toEqual({ id: '/bus/2', label: 'B2 - Wedges' })
		expect(state.namedChoices.dcas[2]).toEqual({ id: '/dca/3', label: 'DCA3 - Band' })
	})

	it('falls back to the generic label for unnamed strips', () => {
		const { state } = seeded()
		expect(state.namedChoices.channels[1]).toEqual({ id: '/ch/2', label: 'Channel 2' })
	})

	it('has one choice per strip on the desk', () => {
		const { state, model } = seeded()
		expect(state.namedChoices.channels).toHaveLength(model.channels)
		expect(state.namedChoices.auxes).toHaveLength(model.auxes)
		expect(state.namedChoices.busses).toHaveLength(model.busses)
		expect(state.namedChoices.matrices).toHaveLength(model.matrices)
		expect(state.namedChoices.mains).toHaveLength(model.mains)
		expect(state.namedChoices.dcas).toHaveLength(model.dcas)
		expect(state.namedChoices.mutegroups).toHaveLength(model.mutegroups)
	})

	it('reaches the strip dropdowns of the actions', () => {
		const { desk, actionHooks } = seeded()
		const sel = (createActions(desk, actionHooks) as Record<string, { options: SomeCompanionActionInputField[] }>)[
			'set-mute'
		].options.find((o) => o.id === 'sel')
		expect(sel?.type === 'dropdown' && sel.choices).toContainEqual({ id: '/ch/1', label: 'CH1 - Kick' })
	})
})
