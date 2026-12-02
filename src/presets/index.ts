import type { CompanionPresetDefinitions, CompanionPresetSection } from '@companion-module/base'
import type { InstanceBaseExt, WingTypes } from '../types.js'
import { meterKinds, type WingConfig } from '../config.js'
import type { WingPresetsContext } from './types.js'
import { createChannelPresets } from './channels.js'
import { createControlPresets } from './control.js'
import { createFxPresets } from './fx.js'
import { createMeterPresets } from './meters.js'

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
	createMeterPresets(context, instance.model, meterKinds(instance.config))

	return [context.sections, context.definitions]
}
