import type { CompanionFeedbackDefinitions } from '@companion-module/base'
import { combineRgb } from '@companion-module/base'
import type { FeedbackSchema } from '../types.js'
import type { DeskContext } from '../desk-context.js'
import { GetDropdown, GetNumberField } from '../choices/common.js'
import { getIdLabelPair } from '../choices/utils.js'
import * as ActionUtil from '../actions/utils.js'
import type { WithOptions } from '../actions/utils.js'
import { parseStrip } from '../paths/strip.js'
import {
	METER_TOKENS,
	meterStripCount,
	meterVariableId,
	type MeterKind,
	type MeterStrip,
	type MeterWord,
} from '../meters/plan.js'
import { clearWarning, FeedbackId, getFeedbackContext, warnOnce } from './utils.js'

type MeterOptions = { sel: string; meter: 'in' | 'out' }
type MeterEvent = WithOptions<Partial<MeterOptions>> & { id: string }

export type MeterFeedbackSchemas = {
	[FeedbackId.SignalPresent]: FeedbackSchema<'boolean', MeterOptions & { threshold: number }>
	[FeedbackId.Clip]: FeedbackSchema<'boolean', MeterOptions & { threshold: number; hold: number }>
}

const isMeterKind = (kind: string): kind is MeterKind => Object.hasOwn(METER_TOKENS, kind)

const SIDES: Record<MeterOptions['meter'], readonly MeterWord[]> = {
	in: ['meter_in_l', 'meter_in_r'],
	out: ['meter_out_l', 'meter_out_r'],
}

export function createMeterFeedbacks(desk: DeskContext): CompanionFeedbackDefinitions<MeterFeedbackSchemas> {
	const ctx = getFeedbackContext(desk)
	const { channels, auxes, busses, matrices, mains } = ctx.state.namedChoices

	const meterOptions = [
		GetDropdown('Selection', 'sel', [...channels, ...auxes, ...busses, ...matrices, ...mains]),
		GetDropdown('Meter', 'meter', [getIdLabelPair('in', 'Input'), getIdLabelPair('out', 'Output')], 'out'),
	]

	const resolveStrip = (sel: string): MeterStrip | undefined => {
		const strip = parseStrip(sel)
		if (!strip || !isMeterKind(strip.kind) || strip.index > meterStripCount(strip.kind, desk.model)) return undefined
		return { kind: strip.kind, index: strip.index }
	}

	/**
	 * Watches the selected strip's meter, so the Meter Stream carries it while the feedback exists.
	 * @returns undefined for a selection without a meter; `target` names the meter read
	 */
	const watchLevel = (name: string, event: MeterEvent): { target: string; level: number | undefined } | undefined => {
		const sel = ActionUtil.getStringWithVariables(event, 'sel')
		const strip = resolveStrip(sel)
		desk.meters.watch(event.id, strip)
		if (!strip) {
			warnOnce(ctx, event.id, `${name}: "${sel}" has no meter`)
			return undefined
		}
		clearWarning(ctx, event.id)
		const side = ActionUtil.getStringWithVariables(event, 'meter') === 'in' ? 'in' : 'out'
		const ids = SIDES[side].map((word) => meterVariableId(strip, word))
		const levels = ids.map((id) => desk.meters.level(id)).filter((db) => db !== undefined)
		return { target: ids[0], level: levels.length > 0 ? Math.max(...levels) : undefined }
	}

	const stopWatching = (event: { id: string }): void => {
		desk.meters.watch(event.id, undefined)
		clearWarning(ctx, event.id)
	}

	return {
		[FeedbackId.SignalPresent]: {
			type: 'boolean',
			name: 'Signal Present',
			description: 'React to a signal on the meter of a channel, aux, bus, matrix or main',
			options: [...meterOptions, GetNumberField('Threshold (dB)', 'threshold', -90, 0, 0.5, -60, true)],
			defaultStyle: { bgcolor: combineRgb(0, 255, 0), color: combineRgb(0, 0, 0) },
			callback: (event) => {
				const level = watchLevel('Signal Present', event)?.level
				return level !== undefined && level > ActionUtil.getNumberWithVariables(event, 'threshold')
			},
			unsubscribe: stopWatching,
		},
		[FeedbackId.Clip]: {
			type: 'boolean',
			name: 'Clip',
			description: 'React to a clip on the meter of a channel, aux, bus, matrix or main',
			options: [
				...meterOptions,
				GetNumberField('Clip Threshold (dB)', 'threshold', -30, 20, 0.5, -0.5, true),
				GetNumberField('Hold (ms)', 'hold', 0, 10_000, 100, 1_000),
			],
			defaultStyle: { bgcolor: combineRgb(255, 0, 0), color: combineRgb(255, 255, 255) },
			callback: (event) => {
				const watched = watchLevel('Clip', event)
				if (!watched) {
					desk.clipHolds.clear(event.id)
					return false
				}
				const threshold = ActionUtil.getNumberWithVariables(event, 'threshold')
				const clipping = watched.level !== undefined && watched.level >= threshold
				const hold = ActionUtil.getNumberWithVariables(event, 'hold')
				return desk.clipHolds.update(event.id, watched.target, clipping, hold)
			},
			unsubscribe: (event) => {
				stopWatching(event)
				desk.clipHolds.clear(event.id)
			},
		},
	}
}
