import type { CompanionFeedbackDefinitions } from '@companion-module/base'
import { combineRgb } from '@companion-module/base'
import type { FeedbackSchema, InstanceBaseExt } from '../types.js'
import type { WingConfig } from '../config.js'
import { GetDropdown } from '../choices/common.js'
import { getIdLabelPair } from '../choices/utils.js'
import { StatusCommands } from '../commands/status.js'
import * as ActionUtil from '../actions/utils.js'
import { StateUtil } from '../state/index.js'
import { atPath, createFeedback, FeedbackId, getFeedbackContext } from './utils.js'
import { IO } from '../commands/io.js'

export type IoFeedbackSchemas = {
	[FeedbackId.MainAltSwitch]: FeedbackSchema<'boolean', { sel: string }>
	[FeedbackId.AesStatus]: FeedbackSchema<'boolean', { aes: string; status: string }>
}

export function createIoFeedbacks(self: InstanceBaseExt<WingConfig>): CompanionFeedbackDefinitions<IoFeedbackSchemas> {
	const ctx = getFeedbackContext(self)
	const { state } = ctx

	return {
		[FeedbackId.MainAltSwitch]: createFeedback(ctx, {
			type: 'boolean',
			name: 'Global Main/Alt',
			description: 'React to the console-wide switch between the main and alt inputs.',
			options: [GetDropdown('Selected', 'sel', [getIdLabelPair('0', 'Main'), getIdLabelPair('1', 'Alt')])],
			defaultStyle: { bgcolor: combineRgb(0, 255, 0), color: combineRgb(0, 0, 0) },
			resolve: () => atPath(IO.altSwitch),
			callback: (event, cmd) => {
				const sel = ActionUtil.getStringWithVariables(event, 'sel')
				const currentValue = StateUtil.getNumberFromState(cmd, state)
				return typeof currentValue === 'number' && `${currentValue}` === sel
			},
		}),
		[FeedbackId.AesStatus]: createFeedback(ctx, {
			type: 'boolean',
			name: 'AES Status',
			description: 'Status of an AES Connection',
			options: [
				GetDropdown('Interface', 'aes', [
					getIdLabelPair('A', 'AES A'),
					getIdLabelPair('B', 'AES B'),
					getIdLabelPair('C', 'AES C'),
				]),
				GetDropdown('Status', 'status', [
					getIdLabelPair('OK', 'OK'),
					getIdLabelPair('ERR', 'Error'),
					getIdLabelPair('UPD', 'Updating'),
					getIdLabelPair('-', 'Not Connected'),
				]),
			],
			defaultStyle: { bgcolor: combineRgb(0, 255, 0), color: combineRgb(0, 0, 0) },
			resolve: (event) => atPath(StatusCommands.AesStatus(ActionUtil.getStringWithVariables(event, 'aes'))),
			callback: (event, cmd) => {
				const status = ActionUtil.getStringWithVariables(event, 'status')
				return StateUtil.getStringFromState(cmd, state) === status
			},
		}),
	}
}
