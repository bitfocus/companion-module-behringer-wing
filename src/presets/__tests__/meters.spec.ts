import { describe, expect, it } from 'vitest'
import type { ButtonGraphicsGaugeElement, CompanionLayeredButtonPresetDefinition } from '@companion-module/base'
import { createFakeInstance } from '../../__tests__/mock/instance.js'
import type { MeterGroup } from '../../variables/index.js'
import { getDeskModel } from '../../models/index.js'
import { WingModel } from '../../models/types.js'
import type { WingPresetsContext } from '../types.js'
import { createPresets } from '../index.js'
import { meterKinds } from '../../config.js'
import { createMeterPresets } from '../meters.js'

function presetsFor(meterGroups?: MeterGroup[], disableMeterVariables?: boolean) {
	const fake = createFakeInstance(WingModel.Full)
	const [sections, definitions] = createPresets(fake.desk, meterKinds({ disableMeterVariables, meterGroups }))
	return { sections, definitions }
}

const green = 0x00ff00
const yellow = 0xffff00
const red = 0xff0000

describe('meter presets', () => {
	it('leave out the Meters section while meter variables are off or no meter group is selected', () => {
		expect(presetsFor(undefined, true).sections.map((s) => s.id)).not.toContain('meters')
		expect(presetsFor([]).sections.map((s) => s.id)).not.toContain('meters')
	})

	it('add one preset per channel when channel meters are enabled', () => {
		const { sections } = presetsFor(['meters-ch'])
		const meters = sections.find((s) => s.id === 'meters')
		expect(meters?.name).toBe('Meters')
		const groups = meters?.definitions as { id: string; name: string; presets: string[] }[]
		expect(groups.map((g) => g.id)).toEqual(['ch-meter'])
		expect(groups[0].name).toBe('Channels')
		expect(groups[0].presets).toHaveLength(40)
		expect(groups[0].presets[0]).toBe('ch1-meter')
		expect(groups[0].presets[39]).toBe('ch40-meter')
	})

	it('add a group per enabled meter group, in group order, and none for the others', () => {
		const { sections } = presetsFor(['meters-mtx', 'meters-ch', 'meters-main'])
		const groups = sections.find((s) => s.id === 'meters')?.definitions as { id: string; presets: string[] }[]
		expect(groups.map((g) => [g.id, g.presets.length])).toEqual([
			['ch-meter', 40],
			['main-meter', 4],
			['mtx-meter', 8],
		])
	})

	it('show the strip name and output L and R gauges from -60 to 0 dB', () => {
		const { definitions } = presetsFor(['meters-ch'])
		const preset = definitions['ch3-meter'] as unknown as CompanionLayeredButtonPresetDefinition
		expect(preset.type).toBe('layered')
		expect(preset.name).toBe('Meter CH 3')
		expect(preset.steps).toEqual([{ down: [], up: [] }])
		expect(preset.feedbacks).toEqual([])

		const text = preset.elements.find((e) => e.type === 'text')
		expect(text?.text).toEqual({ isExpression: true, value: '$(wing:ch3_name) || "CH 3"' })

		const gauges = preset.elements.filter((e): e is ButtonGraphicsGaugeElement => e.type === 'gauge')
		expect(gauges.map((g) => g.value)).toEqual([
			{ isExpression: true, value: '$(wing:ch3_meter_out_l)' },
			{ isExpression: true, value: '$(wing:ch3_meter_out_r)' },
		])
		for (const gauge of gauges) {
			expect(gauge).toMatchObject({ orientation: 'vertical', min: -60, max: 0, trackStyle: 'dimmed', trackAmount: 10 })
			expect(gauge.stops).toEqual([
				{ value: -60, color: green, gradient: false },
				{ value: -18, color: yellow, gradient: false },
				{ value: -6, color: red, gradient: false },
			])
		}
	})

	it('cover every strip of each kind asked for, in the order given', () => {
		const context: WingPresetsContext = { sections: [], definitions: {} }
		createMeterPresets(context, getDeskModel(WingModel.Full), ['main', 'aux', 'bus', 'mtx'])
		const groups = context.sections[0].definitions as { id: string; name: string; presets: string[] }[]
		expect(groups.map((g) => [g.id, g.name, g.presets.length])).toEqual([
			['main-meter', 'Mains', 4],
			['aux-meter', 'Auxes', 8],
			['bus-meter', 'Buses', 16],
			['mtx-meter', 'Matrices', 8],
		])
		const main2 = context.definitions['main2-meter'] as unknown as CompanionLayeredButtonPresetDefinition
		expect(main2.name).toBe('Meter MAIN 2')
		const gauges = main2.elements.filter((e): e is ButtonGraphicsGaugeElement => e.type === 'gauge')
		expect(gauges.map((g) => g.value)).toEqual([
			{ isExpression: true, value: '$(wing:main2_meter_out_l)' },
			{ isExpression: true, value: '$(wing:main2_meter_out_r)' },
		])
	})

	it('add no section for no kinds', () => {
		const context: WingPresetsContext = { sections: [], definitions: {} }
		createMeterPresets(context, getDeskModel(WingModel.Full), [])
		expect(context.sections).toEqual([])
		expect(context.definitions).toEqual({})
	})
})
