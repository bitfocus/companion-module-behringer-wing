import type { CompanionActionDefinitions } from '@companion-module/base'
import { createChannelActions } from '../actions/channel.js'
import { createConfigurationActions } from '../actions/config.js'
import { createOscActions } from './osc.js'
import { createBusActions as createBusActions } from './bus.js'
import type { InstanceBaseExt } from '../types.js'
import type { WingConfig } from '../config.js'
import { createAuxActions } from './auxes.js'
import { createMainActions } from './main.js'
import { createMatrixActions } from './matrix.js'
import { createUsbPlayerActions } from './usbplayer.js'
import { createCardsActions } from './cards.js'
import { createCommonActions } from './common.js'
import { createControlActions } from './control.js'
import { createIoActions } from './io.js'
import { createFxActions } from './fx.js'
import { createCopySourceNamesActions } from './copy-source-names.js'
import { createCopyActions } from './copy.js'
import { createSourceSettingsActions } from './source-settings.js'
import { createRouteOutputsActions } from './route-outputs.js'

export function createActions(self: InstanceBaseExt<WingConfig>): CompanionActionDefinitions {
	const actions = {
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
