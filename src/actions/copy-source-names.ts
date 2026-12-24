import { createModuleLogger } from '@companion-module/base'
import type {
	CompanionActionDefinitions,
	CompanionInputFieldMultiDropdown,
	DropdownChoice,
} from '@companion-module/base'
import type { ActionSchema } from '../types.js'
import type { DeskContext } from '../desk-context.js'
import type { ModelSpec } from '../models/types.js'
import { IO } from '../commands/io.js'
import { StateUtil } from '../state/index.js'
import {
	GetCheckbox,
	GetChoiceIdDescription,
	GetDropdown,
	GetNumberField,
	getSourceGroupChoices,
} from '../choices/common.js'
import { getNumberWithVariables, getStringWithVariables, type WithOptions } from './utils.js'
import { optionToString } from '../options.js'

const logger = createModuleLogger('Actions')

export enum CopySourceNamesActionId {
	CopySourceNames = 'copy-source-names',
}

export type DestinationGroupsOptions = { to: string | string[] }

export type CopySourceNamesActionSchemas = {
	[CopySourceNamesActionId.CopySourceNames]: ActionSchema<
		DestinationGroupsOptions & {
			from: string
			fromStart: number
			toStart: number
			count: number
			name: boolean
			colour: boolean
			icon: boolean
			tags: boolean
		}
	>
}

const SOURCE_PARAMS = [
	{ option: 'name', param: 'name', kind: 'text' },
	{ option: 'colour', param: 'col', kind: 'number' },
	{ option: 'icon', param: 'icon', kind: 'number' },
	{ option: 'tags', param: 'tags', kind: 'text' },
] as const

export function sourceGroupSizes(model: ModelSpec): Record<string, number> {
	return {
		LCL: model.localInputs,
		AUX: model.localAuxIn ?? 8,
		A: 48,
		B: 48,
		C: 48,
		SC: 32,
		USB: 48,
		CRD: 64,
		MOD: 64,
		PLAY: 4,
		AES: model.aesIns,
		USR: 48,
		OSC: 2,
	}
}

/** An expression may give the destinations as comma-separated text, which Companion passes on as is or wrapped in a list. */
export function destinationGroups(event: WithOptions<Partial<DestinationGroupsOptions>>): string[] {
	const raw = event.options.to
	const groups = (Array.isArray(raw) ? raw.map(String) : [optionToString(raw)]).flatMap((text) => text.split(','))
	return [...new Set(groups.map((group) => group.trim()).filter((group) => group !== ''))]
}

export function destinationGroupsDropdown(choices: DropdownChoice[]): CompanionInputFieldMultiDropdown<'to'> {
	return {
		type: 'multidropdown',
		label: 'To',
		id: 'to',
		choices,
		default: ['USB'],
		allowInvalidValues: true,
		expressionDescription: `A list, or a text such as "USB,CRD". ${GetChoiceIdDescription(choices)}`,
	}
}

export function createCopySourceNamesActions(
	desk: DeskContext,
): CompanionActionDefinitions<CopySourceNamesActionSchemas> {
	const osc = desk.osc
	const sizes = sourceGroupSizes(desk.model)
	const groupChoices = getSourceGroupChoices().filter((choice) => String(choice.id) in sizes)
	const maxSize = Math.max(...Object.values(sizes))

	const actions: CompanionActionDefinitions<CopySourceNamesActionSchemas> = {
		[CopySourceNamesActionId.CopySourceNames]: {
			name: 'Copy Source Names',
			description: 'Copy the source settings of a range of input sources to other source groups.',
			options: [
				GetDropdown('From', 'from', groupChoices, 'A'),
				GetNumberField('From Start', 'fromStart', 1, maxSize, 1, 1),
				destinationGroupsDropdown(groupChoices),
				GetNumberField(
					'To Start',
					'toStart',
					1,
					maxSize,
					1,
					1,
					false,
					'The first source in each destination group that receives a copy.',
				),
				GetNumberField(
					'Count',
					'count',
					0,
					maxSize,
					1,
					0,
					false,
					'0 copies as many as fit. Each destination gets at most as many as it has room for.',
				),
				GetCheckbox('Name', 'name', true),
				GetCheckbox('Colour', 'colour', true),
				GetCheckbox('Icon', 'icon', false),
				GetCheckbox('Tags', 'tags', false),
			],
			callback: async (event) => {
				const from = getStringWithVariables(event, 'from')
				const fromStart = getNumberWithVariables(event, 'fromStart')
				const toStart = getNumberWithVariables(event, 'toStart')
				const count = getNumberWithVariables(event, 'count')
				const params = SOURCE_PARAMS.filter(({ option }) => event.options[option])

				const roomFrom = (group: string, start: number) => Math.max(0, (sizes[group] ?? 0) - start + 1)
				if (sizes[from] === undefined) {
					logger.warn(`Copy Source Names skipped: '${from}' is not a source group`)
					return
				}
				const destinations = destinationGroups(event).filter((group) => {
					if (sizes[group] !== undefined) return true
					logger.warn(`Copy Source Names: '${group}' is not a source group, left out`)
					return false
				})
				const wanted = count > 0 ? count : Infinity
				const lengths = new Map(
					destinations.map((group) => [group, Math.min(wanted, roomFrom(from, fromStart), roomFrom(group, toStart))]),
				)
				const sourceLength = Math.max(0, ...lengths.values())

				const sourcePath = (offset: number, param: string) => IO.sourceParam(from, fromStart + offset, param)
				const sourcePaths = Array.from({ length: sourceLength }, (_, offset) =>
					params.map(({ param }) => sourcePath(offset, param)),
				).flat()
				const answered = await Promise.all(sourcePaths.map(async (path) => desk.osc.read(path)))
				const state = desk.state
				const valueAt = (path: string, kind: 'text' | 'number') => StateUtil.getOscValue(path, state)[kind]
				const missing = sourcePaths.filter(
					(path, i) => !answered[i] || valueAt(path, params[i % params.length].kind) === undefined,
				)
				if (missing.length > 0) {
					logger.warn(`Copy Source Names skipped: no answer for ${missing.join(', ')}`)
					return
				}

				for (const [group, length] of lengths) {
					for (let offset = 0; offset < length; offset++) {
						for (const { param, kind } of params) {
							const source = sourcePath(offset, param)
							const path = IO.sourceParam(group, toStart + offset, param)
							// The console's own value is the last argument of a Get reply and of an event alike.
							if (state.get(path)?.at(-1)?.value === state.get(source)?.at(-1)?.value) continue
							osc.set(path, valueAt(source, kind)!)
							state.set(path, state.get(source)!)
						}
					}
				}
			},
		},
	}
	return actions
}
