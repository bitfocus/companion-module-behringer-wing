import type { CompanionActionDefinitions, CompanionActionInfo } from '@companion-module/base'
import type { CompanionActionWithCallback } from './common.js'
import type { InstanceBaseExt } from '../types.js'
import type { WingConfig } from '../config.js'
import type { ModelSpec } from '../models/types.js'
import { IO } from '../commands/io.js'
import { StateUtil } from '../state/index.js'
import { GetCheckbox, GetDropdown, GetNumberField, getSourceGroupChoices, getTextField } from '../choices/common.js'
import { getNumberWithVariables, getStringWithVariables, optionToString } from './utils.js'

export enum CopySourceNamesActionId {
	CopySourceNames = 'copy-source-names',
}

const SOURCE_PARAMS = [
	{ option: 'name', param: 'name', kind: 'text' },
	{ option: 'colour', param: 'col', kind: 'number' },
	{ option: 'icon', param: 'icon', kind: 'number' },
	{ option: 'tags', param: 'tags', kind: 'text' },
] as const

const SOURCE_NAME_MAX_LENGTH = 16

function sourceGroupSizes(model: ModelSpec): Record<string, number> {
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

/** An expression may give the destinations as one comma-separated text instead of a list. */
function destinationGroups(event: CompanionActionInfo): string[] {
	const raw = event.options.to
	const groups = Array.isArray(raw) ? raw.map(String) : optionToString(raw).split(',')
	return [...new Set(groups.map((group) => group.trim()).filter((group) => group !== ''))]
}

export function createCopySourceNamesActions(self: InstanceBaseExt<WingConfig>): CompanionActionDefinitions {
	const send = self.connection!.sendCommand.bind(self.connection)
	const stateHandler = self.stateHandler!
	const logger = self.logger
	const sizes = sourceGroupSizes(self.model)
	const groupChoices = getSourceGroupChoices().filter((choice) => String(choice.id) in sizes)
	const maxSize = Math.max(...Object.values(sizes))

	const actions: { [id in CopySourceNamesActionId]: CompanionActionWithCallback } = {
		[CopySourceNamesActionId.CopySourceNames]: {
			name: 'Copy Source Names',
			description: 'Copy the source settings of a range of input sources to other source groups.',
			options: [
				GetDropdown('From', 'from', groupChoices, 'A'),
				GetNumberField('From Start', 'fromStart', 1, maxSize, 1, 1),
				{
					type: 'multidropdown',
					label: 'To',
					id: 'to',
					choices: groupChoices,
					default: ['USB'],
				},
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
				{ ...GetCheckbox('Name', 'name', true), disableAutoExpression: true },
				{ ...getTextField('Prefix', 'prefix'), isVisibleExpression: `$(options:name) == true` },
				{ ...getTextField('Postfix', 'postfix'), isVisibleExpression: `$(options:name) == true` },
				GetCheckbox('Colour', 'colour', true),
				GetCheckbox('Icon', 'icon', false),
				GetCheckbox('Tags', 'tags', false),
			],
			callback: async (event) => {
				const from = getStringWithVariables(event, 'from')
				const fromStart = getNumberWithVariables(event, 'fromStart')
				const toStart = getNumberWithVariables(event, 'toStart')
				const count = getNumberWithVariables(event, 'count')
				const params = SOURCE_PARAMS.filter(({ option }) => event.options[option] === true)
				const prefix = getStringWithVariables(event, 'prefix')
				const postfix = getStringWithVariables(event, 'postfix')
				const wrapName = (name: string) => `${prefix}${name}${postfix}`.slice(0, SOURCE_NAME_MAX_LENGTH)

				const roomFrom = (group: string, start: number) => Math.max(0, (sizes[group] ?? 0) - start + 1)
				if (sizes[from] === undefined) {
					logger?.warn(`Copy Source Names skipped: '${from}' is not a source group`)
					return
				}
				const destinations = destinationGroups(event).filter((group) => {
					if (sizes[group] !== undefined) return true
					logger?.warn(`Copy Source Names: '${group}' is not a source group, left out`)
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
				const answered = await Promise.all(sourcePaths.map(async (path) => stateHandler.getAndWait(path)))
				const state = stateHandler.state!
				const valueAt = (path: string, kind: 'text' | 'number') => StateUtil.getOscValue(path, state)[kind]
				const missing = sourcePaths.filter(
					(path, i) => !answered[i] || valueAt(path, params[i % params.length].kind) === undefined,
				)
				if (missing.length > 0) {
					logger?.warn(`Copy Source Names skipped: no answer for ${missing.join(', ')}`)
					return
				}

				for (const [group, length] of lengths) {
					for (let offset = 0; offset < length; offset++) {
						for (const { param, kind } of params) {
							const sourceValue = valueAt(sourcePath(offset, param), kind)!
							const value = param === 'name' ? wrapName(String(sourceValue)) : sourceValue
							const path = IO.sourceParam(group, toStart + offset, param)
							if (valueAt(path, kind) === value) continue
							await send(path, value)
							state.set(path, [typeof value === 'string' ? { type: 's', value } : { type: 'i', value }])
						}
					}
				}
			},
		},
	}
	return actions
}
