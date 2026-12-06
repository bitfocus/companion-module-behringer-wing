import type { CompanionFeedbackDefinitions } from '@companion-module/base'
import { combineRgb } from '@companion-module/base'
import type { FeedbackSchema, InstanceBaseExt } from '../types.js'
import type { WingConfig } from '../config.js'
import { GetDropdown } from '../choices/common.js'
import { getIdLabelPair } from '../choices/utils.js'
import * as ActionUtil from '../actions/utils.js'
import { FeedbackId } from './utils.js'

export type ConnectionFeedbackSchemas = {
	[FeedbackId.ConnectionState]: FeedbackSchema<'boolean', { state: string }>
}

export function createConnectionFeedbacks(
	self: InstanceBaseExt<WingConfig>,
): CompanionFeedbackDefinitions<ConnectionFeedbackSchemas> {
	return {
		[FeedbackId.ConnectionState]: {
			type: 'boolean',
			name: 'Connection State',
			description: 'React to whether the module talks to the console, and to a console of the configured model.',
			options: [
				GetDropdown('State', 'state', [
					getIdLabelPair('connected', 'Connected'),
					getIdLabelPair('connecting', 'Connecting / Timed Out'),
					getIdLabelPair('wrong-model', 'Wrong Model'),
				]),
			],
			defaultStyle: { bgcolor: combineRgb(0, 255, 0), color: combineRgb(0, 0, 0) },
			callback: (event) => self.connectionStatus.state === ActionUtil.getStringWithVariables(event, 'state'),
		},
	}
}
