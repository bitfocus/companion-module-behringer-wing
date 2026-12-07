import type { ModelSpec } from '../models/types.js'
import { getAuxSendVariables, getAuxVariables } from './auxiliary.js'
import { getBusSendVariables, getBusVariables } from './bus.js'
import { getChannelSendVariables, getChannelVariables } from './channel.js'
import { getDcaVariables } from './dca.js'
import { getGpioVariables } from './gpio.js'
import { getMainSendVariables, getMainVariables } from './main.js'
import { getMatrixVariables } from './matrix.js'
import { getMuteGroupVariables } from './mutegroup.js'
import { getShowControlVariables } from './showcontrol.js'
import { getStatusVariables } from './status.js'
import { getTalkbackVariables } from './talkback.js'
import { getUsbVariables } from './usb.js'
import { getWliveVariables } from './wlive.js'
import type { VariableFormat } from './format.js'

export interface VariableDefinition {
	variableId: string
	name: string
	path?: string
	/** Set on the variables whose values the handler takes from `path` by lookup */
	format?: VariableFormat
}

export type TabledVariable = { variableId: string; format: VariableFormat }

export function variablesByPath(definitions: readonly VariableDefinition[]): Map<string, TabledVariable[]> {
	const index = new Map<string, TabledVariable[]>()
	for (const { variableId, path, format } of definitions) {
		if (path === undefined || format === undefined) continue
		const listed = index.get(path)
		if (listed) listed.push({ variableId, format })
		else index.set(path, [{ variableId, format }])
	}
	return index
}

type VariableSource = (model: ModelSpec) => VariableDefinition[]

/**
 * Groups of variables that users can leave out, in the order the module defines them.
 * Strip basics (name, level, mute, pan, gain, color...) and the status variables belong to no group and are always
 * defined, since most configurations use them.
 */
export const VariableGroups = [
	{ id: 'channel-sends', label: 'Channel sends', source: getChannelSendVariables },
	{ id: 'aux-sends', label: 'Aux sends', source: getAuxSendVariables },
	{ id: 'bus-sends', label: 'Bus sends', source: getBusSendVariables },
	{ id: 'main-sends', label: 'Main sends', source: getMainSendVariables },
	{ id: 'talkback', label: 'Talkback assigns', source: getTalkbackVariables },
	{ id: 'usb', label: 'USB player and recorder', source: getUsbVariables },
	{ id: 'wlive', label: 'WING Live cards', source: getWliveVariables },
	{ id: 'show-control', label: 'Show control', source: getShowControlVariables },
	{ id: 'gpio', label: 'GPIO', source: getGpioVariables },
] as const satisfies readonly { id: string; label: string; source: VariableSource }[]

export type VariableGroup = (typeof VariableGroups)[number]['id']

export const AllVariableGroups: VariableGroup[] = VariableGroups.map((g) => g.id)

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
 * @param groups groups to include; ids that name no group are ignored. Defaults to all groups.
 * @returns the always defined variables followed by those of the included groups
 */
export function getAllVariables(model: ModelSpec, groups: readonly string[] = AllVariableGroups): VariableDefinition[] {
	const included = VariableGroups.filter((g) => groups.includes(g.id))
	return [...alwaysDefined, ...included.map((g) => g.source)].flatMap((source) => source(model))
}
