import type { CompanionPresetDefinitions, CompanionPresetSection } from '@companion-module/base'
import type { InstanceBaseExt, WingTypes } from '../types.js'
import type { WingConfig } from '../config.js'
import type { WingPresetsContext } from './types.js'
import { createChannelPresets } from './channels.js'
import { createControlPresets } from './control.js'
import { createFxPresets } from './fx.js'
import { createSourceSetupPresets } from './source-setup.js'

export function GetPresets(
	instance: InstanceBaseExt<WingConfig>,
): [CompanionPresetSection<WingTypes>[], CompanionPresetDefinitions<WingTypes>] {
	const context: WingPresetsContext = {
		sections: [],
		definitions: {},
	}

	createChannelPresets(context, instance.model)
	createControlPresets(context)
	createFxPresets(context)
	createSourceSetupPresets(context, instance.model)

	return [context.sections, context.definitions]
}
