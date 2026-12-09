import type { ModelSpec } from '../models/types.js'
import { getAuxSendVariables, getAuxVariables } from './auxiliary.js'
import { getBusSendVariables, getBusVariables } from './bus.js'
import { getChannelSendVariables, getChannelVariables } from './channel.js'
import { getDcaVariables } from './dca.js'
import { getFxVariables } from './fx.js'
import { getGpioVariables } from './gpio.js'
import { getMainSendVariables, getMainVariables } from './main.js'
import { getMatrixVariables } from './matrix.js'
import { meterVariables } from './meters.js'
import type { MeterKind } from '../meters/plan.js'
import { getMuteGroupVariables } from './mutegroup.js'
import { getShowControlVariables } from './showcontrol.js'
import { getStatusVariables } from './status.js'
import { getTalkbackVariables } from './talkback.js'
import { getUsbVariables } from './usb.js'
import { getWliveVariables } from './wlive.js'
import type { VariableFormat } from './format.js'

/** A variable with a `path` takes its value from every message on that path; one without is set by the handler. */
export type VariableDefinition = { variableId: string; name: string } & (
	{ path?: undefined; format?: undefined } | { path: string | readonly string[] | undefined; format: VariableFormat }
)

export type TabledVariable = { variableId: string; format: VariableFormat }

function pathsOf({ path }: VariableDefinition): readonly string[] {
	return path === undefined ? [] : typeof path === 'string' ? [path] : path
}

export function variablesByPath(definitions: readonly VariableDefinition[]): Map<string, TabledVariable[]> {
	const index = new Map<string, TabledVariable[]>()
	for (const definition of definitions) {
		const { variableId, format } = definition
		if (format === undefined) continue
		for (const path of pathsOf(definition)) {
			const listed = index.get(path)
			if (listed) listed.push({ variableId, format })
			else index.set(path, [{ variableId, format }])
		}
	}
	return index
}

export function variablePaths(definitions: readonly VariableDefinition[]): string[] {
	return [...new Set(definitions.flatMap(pathsOf))]
}

type VariableSource = (model: ModelSpec) => VariableDefinition[]

/**
 * Groups of variables, in the order the module defines them.
 * Users leave out the groups they don't use; opt-in groups are left out unless users ask for them.
 * Strip basics (name, level, mute, pan, gain, color...) and the status variables belong to no group and are always
 * defined, since most configurations use them.
 */
export const VariableGroups = [
	{ id: 'channel-sends', label: 'Channel sends', source: getChannelSendVariables, optIn: false },
	{ id: 'aux-sends', label: 'Aux sends', source: getAuxSendVariables, optIn: false },
	{ id: 'bus-sends', label: 'Bus sends', source: getBusSendVariables, optIn: false },
	{ id: 'main-sends', label: 'Main sends', source: getMainSendVariables, optIn: false },
	{ id: 'talkback', label: 'Talkback assigns', source: getTalkbackVariables, optIn: false },
	{ id: 'usb', label: 'USB player and recorder', source: getUsbVariables, optIn: false },
	{ id: 'wlive', label: 'WING Live cards', source: getWliveVariables, optIn: false },
	{ id: 'show-control', label: 'Show control', source: getShowControlVariables, optIn: false },
	{ id: 'gpio', label: 'GPIO', source: getGpioVariables, optIn: false },
	{ id: 'fx', label: 'FX models and delay tempo', source: getFxVariables, optIn: false },
	{ id: 'meters-ch', label: 'Channel meters', source: meterVariables('ch'), optIn: true, meterKind: 'ch' },
	{ id: 'meters-aux', label: 'Aux meters', source: meterVariables('aux'), optIn: true, meterKind: 'aux' },
	{ id: 'meters-bus', label: 'Bus meters', source: meterVariables('bus'), optIn: true, meterKind: 'bus' },
	{ id: 'meters-main', label: 'Main meters', source: meterVariables('main'), optIn: true, meterKind: 'main' },
	{ id: 'meters-mtx', label: 'Matrix meters', source: meterVariables('mtx'), optIn: true, meterKind: 'mtx' },
] as const satisfies readonly {
	id: string
	label: string
	source: VariableSource
	optIn: boolean
	/** Opt-in groups only: the strips whose meters the group holds. */
	meterKind?: MeterKind
}[]

export type VariableGroup = (typeof VariableGroups)[number]['id']
/** The opt-in groups, which hold the meter variables. */
export type MeterGroup = Extract<(typeof VariableGroups)[number], { optIn: true }>['id']

export const AllVariableGroups: VariableGroup[] = VariableGroups.map((g) => g.id)
/** The groups loaded unless skipped. */
export const DefaultVariableGroups: VariableGroup[] = VariableGroups.filter((g) => !g.optIn).map((g) => g.id)
export const MeterGroups = VariableGroups.filter((g) => g.optIn)

const alwaysDefined: VariableSource[] = [
	getChannelVariables,
	getAuxVariables,
	getBusVariables,
	getMatrixVariables,
	getMainVariables,
	getDcaVariables,
	getMuteGroupVariables,
	getStatusVariables,
]

/**
 * Variable definitions for a desk model.
 * @param model desk model, which sets the number of strips, sends and GPIOs
 * @param groups groups to include; ids that name no group are ignored. Defaults to the groups that are not opt-in.
 * @returns the always defined variables followed by those of the included groups
 */
export function getAllVariables(
	model: ModelSpec,
	groups: readonly string[] = DefaultVariableGroups,
): VariableDefinition[] {
	const included = VariableGroups.filter((g) => groups.includes(g.id))
	return [...alwaysDefined, ...included.map((g) => g.source)].flatMap((source) => source(model))
}
