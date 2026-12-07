import type { CompanionFeedbackDefinitions } from '@companion-module/base'
import type { DeskContext } from '../desk-context.js'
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
import { createMeterFeedbacks, type MeterFeedbackSchemas } from './meters.js'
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
	ConnectionFeedbackSchemas &
	MeterFeedbackSchemas

export function createFeedbacks(desk: DeskContext): CompanionFeedbackDefinitions<WingFeedbackSchemas> {
	const feedbacks: CompanionFeedbackDefinitions<WingFeedbackSchemas> = {
		...createIoFeedbacks(desk),
		...createCommonFeedbacks(desk),
		...createUsbPlayerFeedbacks(desk),
		...createCardsFeedbacks(desk),
		...createControlFeedbacks(desk),
		...createConfigurationFeedbacks(desk),
		...createFxFeedbacks(desk),
		...createOscFeedbacks(desk),
		...createStoredFeedbacks(desk),
		...createConnectionFeedbacks(desk),
		...createMeterFeedbacks(desk),
	}

	return feedbacks
}
