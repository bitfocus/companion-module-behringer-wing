import type { CompanionActionDefinitions, JsonValue } from '@companion-module/base'
import type { InstanceBaseExt } from '../types.js'
import type { WingConfig } from '../config.js'
import { getTextField } from '../choices/common.js'
import { StateUtil } from '../state/index.js'
import { getOscPath } from './utils.js'

export enum OscActionId {
	ReadOscValue = 'read-osc-value',
}

export function createOscActions(self: InstanceBaseExt<WingConfig>): CompanionActionDefinitions {
	const stateHandler = self.stateHandler!

	return {
		[OscActionId.ReadOscValue]: {
			name: 'Read OSC Value',
			description: 'Get the value at any console path and return it as the action result.',
			options: [getTextField('Path', 'path', '', 'A console path, e.g. /ch/1/fdr. The hash form /#… works too.')],
			hasResult: true,
			callback: async (event): Promise<JsonValue> => {
				const { path, warning } = getOscPath(event)
				if (warning) {
					self.logger?.warn(warning)
					return null
				}
				if (!(await stateHandler.getAndWait(path))) {
					self.logger?.warn(`Read OSC Value: no answer for ${path}, returning the stored value`)
				}
				const value = StateUtil.getOscValue(path, stateHandler.state!)
				return value.number ?? value.text ?? null
			},
		},
	}
}
