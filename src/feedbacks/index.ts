import type { CompanionFeedbackDefinitions } from '@companion-module/base'
import type { InstanceBaseExt } from '../types.js'
import type { WingConfig } from '../config.js'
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

export function GetFeedbacksList(self: InstanceBaseExt<WingConfig>): CompanionFeedbackDefinitions<WingFeedbackSchemas> {
	const feedbacks: CompanionFeedbackDefinitions<WingFeedbackSchemas> = {
		...createIoFeedbacks(self),
		...createCommonFeedbacks(self),
		...createUsbPlayerFeedbacks(self),
		...createCardsFeedbacks(self),
		...createControlFeedbacks(self),
		...createConfigurationFeedbacks(self),
		...createFxFeedbacks(self),
		...createOscFeedbacks(self),
		...createStoredFeedbacks(self),
		...createConnectionFeedbacks(self),
	}

	return feedbacks
}
