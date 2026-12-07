import type { CompanionFeedbackDefinitions } from '@companion-module/base'
import { combineRgb } from '@companion-module/base'
import type { FeedbackSchema } from '../types.js'
import type { DeskContext } from '../desk-context.js'
import { GetDropdown } from '../choices/common.js'
import { getIdLabelPair } from '../choices/utils.js'
import { getGpios } from '../choices/control.js'
import { ControlCommands, Desk, Library } from '../commands/control.js'
import * as ActionUtil from '../actions/utils.js'
import { StateUtil } from '../state/index.js'
import { atPath, createFeedback, FeedbackId, getFeedbackContext, stateMatchesNumberOption } from './utils.js'

export type ControlFeedbackSchemas = {
	[FeedbackId.GpioState]: FeedbackSchema<'boolean', { sel: string; state: string }>
	[FeedbackId.ActiveScene]: FeedbackSchema<'boolean', { scene: string }>
	[FeedbackId.SofActive]: FeedbackSchema<'boolean', { channel: string }>
	[FeedbackId.StripSelected]: FeedbackSchema<'boolean', { channel: string }>
}

export function createControlFeedbacks(desk: DeskContext): CompanionFeedbackDefinitions<ControlFeedbackSchemas> {
	const ctx = getFeedbackContext(desk)
	const model = desk.model
	const selectableStrips = [
		...ctx.state.namedChoices.channels,
		...ctx.state.namedChoices.auxes,
		...ctx.state.namedChoices.busses,
		...ctx.state.namedChoices.mains,
		...ctx.state.namedChoices.matrices,
	]

	return {
		[FeedbackId.GpioState]: createFeedback(ctx, {
			type: 'boolean',
			name: 'GPIO State',
			description: "React to a change in a gpio's state",
			options: [
				GetDropdown('Selection', 'sel', getGpios(4)),
				GetDropdown('State', 'state', [getIdLabelPair('1', 'On'), getIdLabelPair('0', 'Off')]),
			],
			defaultStyle: { bgcolor: combineRgb(0, 255, 0), color: combineRgb(0, 0, 0) },
			resolve: (event) => atPath(ControlCommands.GpioReadState(ActionUtil.getNumberWithVariables(event, 'sel'))),
			callback: (event, cmd) => stateMatchesNumberOption(ctx.state, event, cmd, 'state'),
		}),
		[FeedbackId.ActiveScene]: createFeedback(ctx, {
			type: 'boolean',
			name: 'Active Scene',
			description: 'React to the currently active scene',
			options: [GetDropdown('Scene', 'scene', ctx.state.namedChoices.scenes)],
			defaultStyle: { bgcolor: combineRgb(0, 255, 0), color: combineRgb(0, 0, 0) },
			resolve: () => atPath(Library.activeSceneIndex),
			callback: (event, cmd) => {
				const sceneName = ActionUtil.getStringWithVariables(event, 'scene')
				const sceneNumber = ctx.state.sceneNameToIdMap.get(sceneName) ?? 0
				const currentSceneNumber = StateUtil.getNumberFromState(cmd, ctx.state)
				return typeof currentSceneNumber === 'number' && currentSceneNumber === sceneNumber
			},
		}),
		[FeedbackId.SofActive]: createFeedback(ctx, {
			type: 'boolean',
			name: 'SOF Active',
			description: 'React to the Sends on Fade mode',
			options: [
				GetDropdown(
					'Channel',
					'channel',
					[
						{ id: 'off', label: 'Off' },
						...ctx.state.namedChoices.channels,
						...ctx.state.namedChoices.auxes,
						...ctx.state.namedChoices.busses,
						...ctx.state.namedChoices.mains,
						...ctx.state.namedChoices.matrices,
					],
					'off',
				),
			],
			defaultStyle: { bgcolor: combineRgb(0, 255, 0), color: combineRgb(0, 0, 0) },
			resolve: () => atPath(Desk.sendsOnFader),
			callback: (event, cmd) => {
				const channel = ActionUtil.getStringWithVariables(event, 'channel')
				const channelIndex = ActionUtil.getStripIndexFromString(model, channel)
				const currentSelectedIndex = StateUtil.getNumberFromState(cmd, ctx.state)
				return currentSelectedIndex === channelIndex
			},
		}),
		[FeedbackId.StripSelected]: createFeedback(ctx, {
			type: 'boolean',
			name: 'Strip Selected',
			description: 'React to the channel strip selected on the console',
			options: [GetDropdown('Channel', 'channel', selectableStrips)],
			defaultStyle: { bgcolor: combineRgb(0, 255, 0), color: combineRgb(0, 0, 0) },
			resolve: () => atPath(Desk.selectedIndex),
			callback: (event, cmd) => {
				const selected = ctx.state.get(cmd)?.[0]
				if (!selected) return false
				const channel = ActionUtil.getStringWithVariables(event, 'channel')
				return ActionUtil.getStripIndexFromSelidx(selected) === ActionUtil.getStripIndexFromString(model, channel)
			},
		}),
	}
}
