import type { CompanionFeedbackDefinitions } from '@companion-module/base'
import { combineRgb } from '@companion-module/base'
import type { FeedbackSchema, InstanceBaseExt } from '../types.js'
import type { WingConfig } from '../config.js'
import { GetDropdown } from '../choices/common.js'
import { getIdLabelPair } from '../choices/utils.js'
import * as ActionUtil from '../actions/utils.js'
import { StateUtil } from '../state/index.js'
import { atPath, createFeedback, FeedbackId, getFeedbackContext } from './utils.js'
import { Player, Recorder } from '../commands/usbplayer.js'

export type UsbPlayerFeedbackSchemas = {
	[FeedbackId.RecorderState]: FeedbackSchema<'boolean', { state: string }>
	[FeedbackId.PlayerState]: FeedbackSchema<'boolean', { state: string }>
}

export function createUsbPlayerFeedbacks(
	self: InstanceBaseExt<WingConfig>,
): CompanionFeedbackDefinitions<UsbPlayerFeedbackSchemas> {
	const ctx = getFeedbackContext(self)
	const { state } = ctx

	return {
		[FeedbackId.RecorderState]: createFeedback(ctx, {
			type: 'boolean',
			name: 'USB Recorder State',
			description: 'React to the current state of the USB Recorder',
			options: [
				GetDropdown('State', 'state', [
					getIdLabelPair('REC', 'Recording'),
					getIdLabelPair('PAUSE', 'Paused'),
					getIdLabelPair('STOP', 'Stopped'),
				]),
			],
			defaultStyle: { bgcolor: combineRgb(255, 0, 0), color: combineRgb(255, 255, 255) },
			resolve: () => atPath(Recorder.activeState),
			callback: (event, cmd) =>
				StateUtil.getStringFromState(cmd, state) === ActionUtil.getStringWithVariables(event, 'state'),
		}),
		[FeedbackId.PlayerState]: createFeedback(ctx, {
			type: 'boolean',
			name: 'USB Player State',
			description: 'React to the current state of the USB Player',
			options: [
				GetDropdown('State', 'state', [
					getIdLabelPair('PLAY', 'Playing'),
					getIdLabelPair('PAUSE', 'Paused'),
					getIdLabelPair('STOP', 'Stopped'),
				]),
			],
			defaultStyle: { bgcolor: combineRgb(0, 255, 0), color: combineRgb(0, 0, 0) },
			resolve: () => atPath(Player.activeState),
			callback: (event, cmd) =>
				StateUtil.getStringFromState(cmd, state) === ActionUtil.getStringWithVariables(event, 'state'),
		}),
	}
}
