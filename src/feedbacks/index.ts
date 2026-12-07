import type { CompanionFeedbackDefinitions } from '@companion-module/base'
import type { DeskContext } from '../desk-context.js'
import type { TapTempo } from '../handlers/tap-tempo.js'
import type { ConnectionStatus } from '../handlers/connection-status.js'
import { createCommonFeedbacks, type CommonFeedbackSchemas } from './common.js'
import { createConfigurationFeedbacks, type ConfigFeedbackSchemas } from './config.js'
import { createControlFeedbacks, type ControlFeedbackSchemas } from './control.js'
import { createIoFeedbacks, type IoFeedbackSchemas } from './io.js'
import { createUsbPlayerFeedbacks, type UsbPlayerFeedbackSchemas } from './usbplayer.js'
import { createCardsFeedbacks, type CardsFeedbackSchemas } from './cards.js'
import { createFxFeedbacks, type FxFeedbackSchemas } from './fx.js'
import { createOscFeedbacks, type OscFeedbackSchemas } from './osc.js'
import { createStoredFeedbacks, type StoredFeedbackSchemas } from './stored.js'
import { createConnectionFeedbacks, type ConnectionFeedbackSchemas } from './connection.js'
import { FeedbackId } from './utils.js'

export { FeedbackId }

export type WingFeedbackSchemas = IoFeedbackSchemas &
	CommonFeedbackSchemas &
	UsbPlayerFeedbackSchemas &
	CardsFeedbackSchemas &
	ControlFeedbackSchemas &
	ConfigFeedbackSchemas &
	FxFeedbackSchemas &
	OscFeedbackSchemas &
	StoredFeedbackSchemas &
	ConnectionFeedbackSchemas

export interface FeedbackHooks {
	tapTempo: TapTempo
	connectionStatus: ConnectionStatus
}

export function createFeedbacks(
	desk: DeskContext,
	hooks: FeedbackHooks,
): CompanionFeedbackDefinitions<WingFeedbackSchemas> {
	const feedbacks: CompanionFeedbackDefinitions<WingFeedbackSchemas> = {
		...createIoFeedbacks(desk),
		...createCommonFeedbacks(desk),
		...createUsbPlayerFeedbacks(desk),
		...createCardsFeedbacks(desk),
		...createControlFeedbacks(desk),
		...createConfigurationFeedbacks(desk),
		...createFxFeedbacks(desk, hooks.tapTempo),
		...createOscFeedbacks(desk),
		...createStoredFeedbacks(desk),
		...createConnectionFeedbacks(hooks.connectionStatus),
	}

	return feedbacks
}
