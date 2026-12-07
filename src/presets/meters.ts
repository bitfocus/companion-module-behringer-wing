import { combineRgb, type ButtonGraphicsGaugeElement, type SomeButtonGraphicsElement } from '@companion-module/base'
import type { WingPresetsContext } from './types.js'
import type { ModelSpec } from '../models/types.js'
import { meterStripCount, type MeterKind } from '../meters/plan.js'

const kindNames: Record<MeterKind, { name: string; label: string }> = {
	ch: { name: 'Channels', label: 'CH' },
	aux: { name: 'Auxes', label: 'AUX' },
	bus: { name: 'Buses', label: 'BUS' },
	main: { name: 'Mains', label: 'MAIN' },
	mtx: { name: 'Matrices', label: 'MTX' },
}

// A plain gauge default the user can retune on the button; -18 and -6 dB mark nominal and near-clip levels.
const stops: ButtonGraphicsGaugeElement['stops'] = [
	{ value: -60, color: combineRgb(0, 255, 0), gradient: false },
	{ value: -18, color: combineRgb(255, 255, 0), gradient: false },
	{ value: -6, color: combineRgb(255, 0, 0), gradient: false },
]

function gauge(id: string, variable: string, x: number): ButtonGraphicsGaugeElement {
	return {
		type: 'gauge',
		id,
		name: id === 'meter-l' ? 'Meter Left' : 'Meter Right',
		x,
		y: 35,
		width: 40,
		height: 60,
		orientation: 'vertical',
		min: -60,
		max: 0,
		multiColour: true,
		stops,
		// Companion draws the unfilled track at 70% of the stop colours by default, which competes with the level.
		trackStyle: 'dimmed',
		trackAmount: 10,
		value: { isExpression: true, value: `$(wing:${variable})` },
	}
}

function meterElements(kind: MeterKind, index: number, fallback: string): SomeButtonGraphicsElement[] {
	return [
		{
			type: 'text',
			id: 'name',
			name: 'Name',
			x: 0,
			y: 0,
			width: 100,
			height: 30,
			text: { isExpression: true, value: `$(wing:${kind}${index}_name) || ${JSON.stringify(fallback)}` },
			color: combineRgb(255, 255, 255),
		},
		gauge('meter-l', `${kind}${index}_meter_out_l`, 7),
		gauge('meter-r', `${kind}${index}_meter_out_r`, 53),
	]
}

/**
 * Adds a "Meters" section with one gauge button per strip of each kind; no section when `kinds` is empty.
 * @param kinds the enabled meter kinds, in the order their groups appear
 * @param model sets the number of strips of each kind
 */
export function createMeterPresets(context: WingPresetsContext, model: ModelSpec, kinds: readonly MeterKind[]): void {
	if (kinds.length === 0) return

	context.sections.push({
		id: 'meters',
		name: 'Meters',
		definitions: kinds.map((kind) => {
			const { name, label } = kindNames[kind]
			const presets: string[] = []
			for (let index = 1; index <= meterStripCount(kind, model); index++) {
				const presetId = `${kind}${index}-meter`
				context.definitions[presetId] = {
					type: 'layered',
					name: `Meter ${label} ${index}`,
					elements: meterElements(kind, index, `${label} ${index}`),
					steps: [{ down: [], up: [] }],
					feedbacks: [],
				}
				presets.push(presetId)
			}
			return { id: `${kind}-meter`, type: 'simple' as const, name, presets }
		}),
	})
}
