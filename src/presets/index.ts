import type { CompanionPresetDefinitions, CompanionPresetSection } from '@companion-module/base'
import type { WingTypes } from '../types.js'
import type { DeskContext } from '../desk-context.js'
import type { WingPresetsContext } from './types.js'
import { createChannelPresets } from './channels.js'
import { createControlPresets } from './control.js'
import { createFxPresets } from './fx.js'
import { createSourceSetupPresets } from './source-setup.js'

export function createPresets(
	desk: DeskContext,
): [CompanionPresetSection<WingTypes>[], CompanionPresetDefinitions<WingTypes>] {
	const context: WingPresetsContext = {
		sections: [],
		definitions: {},
	}

	createChannelPresets(context, desk.model)
	createControlPresets(context)
	createFxPresets(context)
	createSourceSetupPresets(context, desk.model)

	return [context.sections, context.definitions]
}
