import type { CompanionPresetDefinitions, CompanionPresetSection } from '@companion-module/base'
import type { WingTypes } from '../types.js'
import type { DeskContext } from '../desk-context.js'
import type { MeterKind } from '../meters/plan.js'
import type { WingPresetsContext } from './types.js'
import { createChannelPresets } from './channels.js'
import { createControlPresets } from './control.js'
import { createFxPresets } from './fx.js'
import { createMeterPresets } from './meters.js'
import { createSourceSetupPresets } from './source-setup.js'

export function createPresets(
	desk: DeskContext,
	meterKinds: readonly MeterKind[] = [],
): [CompanionPresetSection<WingTypes>[], CompanionPresetDefinitions<WingTypes>] {
	const context: WingPresetsContext = {
		sections: [],
		definitions: {},
	}

	createChannelPresets(context, desk.model)
	createControlPresets(context)
	createFxPresets(context)
	createMeterPresets(context, desk.model, meterKinds)
	createSourceSetupPresets(context, desk.model)

	return [context.sections, context.definitions]
}
