import type { CompanionActionDefinitions } from '@companion-module/base'
import { createChannelActions, type ChannelActionSchemas } from '../actions/channel.js'
import { createConfigurationActions, type ConfigActionSchemas } from '../actions/config.js'
import { createOscActions, type OscActionSchemas } from './osc.js'
import { createBusActions, type BusActionSchemas } from './bus.js'
import type { InstanceBaseExt } from '../types.js'
import type { WingConfig } from '../config.js'
import { createAuxActions, type AuxActionSchemas } from './auxes.js'
import { createMainActions, type MainActionSchemas } from './main.js'
import { createMatrixActions, type MatrixActionSchemas } from './matrix.js'
import { createUsbPlayerActions, type UsbPlayerActionSchemas } from './usbplayer.js'
import { createCardsActions, type CardsActionSchemas } from './cards.js'
import { createCommonActions, type CommonActionSchemas } from './common.js'
import { createControlActions, type ControlActionSchemas } from './control.js'
import { createIoActions, type IoActionSchemas } from './io.js'
import { createFxActions, type FxActionSchemas } from './fx.js'
import { createCopySourceNamesActions, type CopySourceNamesActionSchemas } from './copy-source-names.js'
import { createCopyActions, type CopyActionSchemas } from './copy.js'
import { createSourceSettingsActions, type SourceSettingsActionSchemas } from './source-settings.js'
import { createRouteOutputsActions, type RouteOutputsActionSchemas } from './route-outputs.js'

export type WingActionSchemas = CommonActionSchemas &
	OscActionSchemas &
	ChannelActionSchemas &
	BusActionSchemas &
	AuxActionSchemas &
	MainActionSchemas &
	MatrixActionSchemas &
	UsbPlayerActionSchemas &
	CardsActionSchemas &
	ConfigActionSchemas &
	ControlActionSchemas &
	IoActionSchemas &
	FxActionSchemas &
	CopySourceNamesActionSchemas &
	SourceSettingsActionSchemas &
	CopyActionSchemas &
	RouteOutputsActionSchemas

export function createActions(self: InstanceBaseExt<WingConfig>): CompanionActionDefinitions<WingActionSchemas> {
	const actions: CompanionActionDefinitions<WingActionSchemas> = {
		...createCommonActions(self),
		...createOscActions(self),
		...createChannelActions(self),
		...createBusActions(self),
		...createAuxActions(self),
		...createMainActions(self),
		...createMatrixActions(self),
		...createUsbPlayerActions(self),
		...createCardsActions(self),
		...createConfigurationActions(self),
		...createControlActions(self),
		...createIoActions(self),
		...createFxActions(self),
		...createCopySourceNamesActions(self),
		...createSourceSettingsActions(self),
		...createCopyActions(self),
		...createRouteOutputsActions(self),
	}

	return actions
}
