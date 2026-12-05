import { combineRgb } from '@companion-module/base'
import type { WingPresetsContext } from './types.js'
import type { ModelSpec } from '../models/types.js'
import { sourceGroupSizes } from '../actions/copy-source-names.js'
import { SourceSettingsActionId } from '../actions/source-settings.js'
import { getSourceGroupChoices } from '../choices/common.js'

const PREFIXES: Record<string, string> = {
	LCL: 'Local ',
	AUX: 'Aux ',
	A: 'A',
	B: 'B',
	C: 'C',
	SC: 'SC ',
	USB: 'USB ',
	CRD: 'Dante ',
	MOD: 'Mod ',
	PLAY: 'Player ',
	AES: 'AES ',
	USR: 'User ',
	OSC: 'Osc ',
}

const expression = (value: string) => ({ isExpression: true as const, value })

/** The prefix and range are button local variables, so the user can change them after placing the button. */
export function createSourceSetupPresets(context: WingPresetsContext, model: ModelSpec): void {
	const sizes = sourceGroupSizes(model)
	const groups = getSourceGroupChoices().filter((choice) => String(choice.id) in sizes)
	const presetIds: string[] = []

	for (const { id, label } of groups) {
		const group = String(id)
		const prefix = PREFIXES[group]
		const presetId = `source-setup-${group.toLowerCase()}`
		presetIds.push(presetId)
		context.definitions[presetId] = {
			type: 'simple',
			name: `Name ${label} sources ${prefix}1 to ${prefix}${sizes[group]}`,
			style: {
				text: `NAME\n${label}`,
				size: 'auto',
				color: combineRgb(255, 255, 255),
				bgcolor: combineRgb(0, 0, 0),
			},
			localVariables: [
				{ variableType: 'simple', variableName: 'prefix', startupValue: prefix },
				{ variableType: 'simple', variableName: 'first', startupValue: 1 },
				{ variableType: 'simple', variableName: 'last', startupValue: sizes[group] },
				{ variableType: 'simple', variableName: 'n', startupValue: 1 },
			],
			steps: [
				{
					down: [
						{ actionId: 'internal:localVariableSet', options: { name: 'n', value: expression('$(local:first)') } },
						{
							actionId: 'internal:logicWhile',
							options: {},
							children: {
								condition: [
									{
										feedbackId: 'internal:checkExpression',
										options: { expression: '$(local:n) <= $(local:last)' },
									},
								],
								actions: [
									{
										actionId: SourceSettingsActionId.SetSourceName,
										options: { group, source: expression('$(local:n)'), name: '$(local:prefix)$(local:n)' },
									},
									{
										actionId: 'internal:localVariableSet',
										options: { name: 'n', value: expression('$(local:n) + 1') },
									},
								],
							},
						},
					],
					up: [],
				},
			],
			feedbacks: [],
		}
	}

	context.sections.push({
		id: 'source-setup',
		name: 'Source Setup',
		definitions: [{ id: 'source-setup-names', type: 'simple', name: 'Name a Source Group', presets: presetIds }],
	})
}
