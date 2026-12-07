import { createModuleLogger } from '@companion-module/base'
import type { CompanionActionDefinitions } from '@companion-module/base'
import type { ActionSchema } from '../types.js'
import type { DeskContext } from '../desk-context.js'
import type { ModelSpec } from '../models/types.js'
import { IO } from '../commands/io.js'
import { getIdLabelPair } from '../choices/utils.js'
import { GetDropdown, GetNumberField } from '../choices/common.js'
import { getNumberWithVariables, getStringWithVariables } from './utils.js'
import {
	destinationGroups,
	destinationGroupsDropdown,
	sourceGroupSizes,
	type DestinationGroupsOptions,
} from './copy-source-names.js'

const logger = createModuleLogger('Actions')

export enum RouteOutputsActionId {
	RouteOutputs = 'route-outputs',
}

export type RouteOutputsActionSchemas = {
	[RouteOutputsActionId.RouteOutputs]: ActionSchema<
		DestinationGroupsOptions & { src: string; srcStart: number; outStart: number; count: number }
	>
}

const OFF = 'OFF'

const SOURCE_CHOICES = [
	getIdLabelPair(OFF, 'Off'),
	getIdLabelPair('LCL', 'Local'),
	getIdLabelPair('AUX', 'Aux'),
	getIdLabelPair('A', 'AES50 A'),
	getIdLabelPair('B', 'AES50 B'),
	getIdLabelPair('C', 'AES50 C'),
	getIdLabelPair('SC', 'StageConnect'),
	getIdLabelPair('USB', 'USB'),
	getIdLabelPair('CRD', 'Card'),
	getIdLabelPair('MOD', 'Module'),
	getIdLabelPair('PLAY', 'USB Player'),
	getIdLabelPair('AES', 'AES/EBU'),
	getIdLabelPair('USR', 'User Signal'),
	getIdLabelPair('OSC', 'Oscillator'),
	getIdLabelPair('BUS', 'Bus'),
	getIdLabelPair('MAIN', 'Main'),
	getIdLabelPair('MTX', 'Matrix'),
	getIdLabelPair('SEND', 'FX Send'),
	getIdLabelPair('MON', 'Monitor'),
]

const OUTPUT_CHOICES = [
	getIdLabelPair('LCL', 'Local'),
	getIdLabelPair('AUX', 'Aux'),
	getIdLabelPair('A', 'AES50 A'),
	getIdLabelPair('B', 'AES50 B'),
	getIdLabelPair('C', 'AES50 C'),
	getIdLabelPair('SC', 'StageConnect'),
	getIdLabelPair('USB', 'USB'),
	getIdLabelPair('CRD', 'Card'),
	getIdLabelPair('MOD', 'Module'),
	getIdLabelPair('AES', 'AES/EBU'),
	getIdLabelPair('REC', 'Recorder'),
]

function routeSourceSizes(model: ModelSpec): Record<string, number> {
	// `in` counts each side of a stereo mix, so Bus 1 is 1 and 2.
	return {
		...sourceGroupSizes(model),
		BUS: model.busses * 2,
		MAIN: model.mains * 2,
		MTX: model.matrices * 2,
		SEND: 32,
		MON: 4,
	}
}

function outputGroupSizes(model: ModelSpec): Record<string, number> {
	return {
		LCL: model.localOutputs,
		AUX: model.localAuxOut ?? 8,
		A: 48,
		B: 48,
		C: 48,
		SC: 32,
		USB: 48,
		CRD: 64,
		MOD: 64,
		AES: model.aesOut,
		REC: 4,
	}
}

export function createRouteOutputsActions(desk: DeskContext): CompanionActionDefinitions<RouteOutputsActionSchemas> {
	const send = desk.send
	const sourceSizes = routeSourceSizes(desk.model)
	const outputSizes = outputGroupSizes(desk.model)
	const sourceChoices = SOURCE_CHOICES.filter((choice) => choice.id === OFF || String(choice.id) in sourceSizes)
	const maxSize = Math.max(...Object.values(sourceSizes), ...Object.values(outputSizes))

	const actions: CompanionActionDefinitions<RouteOutputsActionSchemas> = {
		[RouteOutputsActionId.RouteOutputs]: {
			name: 'Route Outputs',
			description: 'Patch a range of sources to a range of outputs in one or more output groups.',
			options: [
				GetDropdown('Source', 'src', sourceChoices, 'A'),
				GetNumberField('Source Start', 'srcStart', 1, maxSize, 1, 1),
				destinationGroupsDropdown(OUTPUT_CHOICES),
				GetNumberField('Output Start', 'outStart', 1, maxSize, 1, 1),
				GetNumberField(
					'Count',
					'count',
					0,
					maxSize,
					1,
					0,
					false,
					'0 routes as many as fit. Each output group gets at most as many as it has room for.',
				),
			],
			callback: async (event) => {
				const src = getStringWithVariables(event, 'src')
				const srcStart = getNumberWithVariables(event, 'srcStart')
				const outStart = getNumberWithVariables(event, 'outStart')
				const count = getNumberWithVariables(event, 'count')

				if (src !== OFF && sourceSizes[src] === undefined) {
					logger.warn(`Route Outputs skipped: '${src}' is not a source group`)
					return
				}
				const outputs = destinationGroups(event).filter((group) => {
					if (outputSizes[group] !== undefined) return true
					logger.warn(`Route Outputs: '${group}' is not an output group, left out`)
					return false
				})

				const room = (size: number, start: number) => Math.max(0, size - start + 1)
				const sourceRoom = src === OFF ? Infinity : room(sourceSizes[src], srcStart)
				const sets: [string, string | number][] = []
				const skipped: string[] = []
				for (const group of outputs) {
					const fit = Math.min(sourceRoom, room(outputSizes[group], outStart))
					const length = count > 0 ? Math.min(count, fit) : fit
					if (count > length) {
						const first = outStart + length
						const last = outStart + count - 1
						skipped.push(first === last ? `${group} ${first}` : `${group} ${first}-${last}`)
					}
					for (let offset = 0; offset < length; offset++) {
						sets.push([IO.outputParam(group, outStart + offset, 'grp'), src])
						if (src !== OFF) sets.push([IO.outputParam(group, outStart + offset, 'in'), srcStart + offset])
					}
				}
				if (skipped.length > 0) {
					logger.warn(`Route Outputs skipped ${skipped.join(', ')}: past the end of the source or output group`)
				}

				for (const [path, value] of sets) await send(path, value)
			},
		},
	}
	return actions
}
