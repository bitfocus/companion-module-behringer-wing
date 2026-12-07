import type { CompanionActionDefinitions } from '@companion-module/base'
import { Regex } from '@companion-module/base'
import type { ActionSchema, InstanceBaseExt } from '../types.js'
import type { WingConfig } from '../config.js'
import { ControlCommands, Desk, Library, Lights } from '../commands/control.js'
import { StateUtil } from '../state/index.js'
import { getIdLabelPair } from '../choices/utils.js'
import { getGpioModes } from '../choices/control.js'
import { getGpios } from '../choices/control.js'
import { FadeDurationChoice, type FadeOptions } from '../choices/fades.js'
import * as ActionUtil from './utils.js'
import { num, setter, str } from './factories.js'
import { GetDropdown, GetNumberField, GetOnOffToggleDropdown } from '../choices/common.js'

export enum OtherActionId {
	RecallSceneByName = 'recall-scene-by-name',
	RecallSceneByNumber = 'recall-scene-by-number',
	SendLibraryAction = 'send-library-action',
	SetGpioMode = 'set-gpio-mode',
	SetGpioState = 'set-gpio-state',
	SaveNow = 'save-now',
	SetSOF = 'set-sof',
	SetSelected = 'set-selected',
	SetLightIntensities = 'set-light-intensities',
}

type LightIntensities = Record<
	'lamp' | 'btns' | 'leds' | 'meters' | 'rgbleds' | 'chlcds' | 'chlcdctr' | 'chedit' | 'main' | 'glow' | 'patch',
	string
>

export type ControlActionSchemas = {
	[OtherActionId.RecallSceneByName]: ActionSchema<{ sceneName: string }>
	[OtherActionId.RecallSceneByNumber]: ActionSchema<{ sceneId: number }>
	[OtherActionId.SendLibraryAction]: ActionSchema<{ act: string }>
	[OtherActionId.SetGpioMode]: ActionSchema<{ mode: string; gpio: string }>
	[OtherActionId.SetGpioState]: ActionSchema<{ sel: string; state: string }>
	[OtherActionId.SaveNow]: ActionSchema<Record<never, never>>
	[OtherActionId.SetSOF]: ActionSchema<{ toggle: boolean; channel: string }>
	[OtherActionId.SetSelected]: ActionSchema<{ channel: string }>
	[OtherActionId.SetLightIntensities]: ActionSchema<LightIntensities & FadeOptions>
}

export function createControlActions(
	self: InstanceBaseExt<WingConfig>,
): CompanionActionDefinitions<ControlActionSchemas> {
	const send = self.connection!.sendCommand.bind(self.connection)
	const state = self.stateHandler?.state
	if (!state) throw new Error('State handler or state is not available')
	const ensureLoaded = self.stateHandler!.ensureLoaded.bind(self.stateHandler)
	const subscriptions = self.feedbackHandler?.subscriptions
	if (!subscriptions) throw new Error('Feedback handler or subscriptions are not available')
	const model = self.model

	const actions: CompanionActionDefinitions<ControlActionSchemas> = {
		[OtherActionId.RecallSceneByName]: {
			name: 'Recall Scene by Name',
			description:
				'ATTENTION: if you have the same scene name twice in your show, you will not be able to recall it by name! In this case, use the "Recall Scene by Number" action instead.',
			options: [GetDropdown('Scene Name', 'sceneName', state.namedChoices.scenes)],
			callback: async (event) => {
				const sceneName = ActionUtil.getStringWithVariables(event, 'sceneName')
				const sceneId = state.sceneNameToIdMap.get(sceneName) ?? 0
				await send(Library.sceneSelectionIndex, sceneId)
				await send(Library.action, 'GO')
			},
			subscribe: () => {
				subscriptions.subscribePoll(Library.scenes)
				ensureLoaded(Library.activeSceneIndex)
				ensureLoaded(Library.node, '?')
			},
			optionsToMonitorForSubscribe: [],
			unsubscribe: () => {
				subscriptions.unsubscribePoll(Library.scenes)
			},
		},
		[OtherActionId.RecallSceneByNumber]: {
			name: 'Recall Scene by Number',
			description: 'Recall scene in a show by its number',
			options: [GetNumberField('Scene Number', 'sceneId', 1, 16384)],
			callback: async (event) => {
				const sceneId = ActionUtil.getNumberWithVariables(event, 'sceneId')
				await send(Library.sceneSelectionIndex, sceneId)
				await send(Library.action, 'GO')
			},
			subscribe: () => {
				ensureLoaded(Library.activeSceneIndex)
				ensureLoaded(Library.node, '?')
			},
			optionsToMonitorForSubscribe: [],
			learn: () => {
				const cmd = Library.activeSceneIndex
				const sceneId = StateUtil.getNumberFromState(cmd, state)
				return { sceneId: sceneId }
			},
		},
		[OtherActionId.SendLibraryAction]: {
			name: 'Send Library Action',
			description: 'Trigger a library action (Select and navigate scenes in a show)',
			options: [
				GetDropdown(
					'Action',
					'act',
					[
						getIdLabelPair('GOPREV', 'Select Previous and Go'),
						getIdLabelPair('GONEXT', 'Select Next and Go'),
						getIdLabelPair('GO', 'Go'),
						getIdLabelPair('PREV', 'Select Previous'),
						getIdLabelPair('NEXT', 'Select Next'),
						//getIdLabelPair('GOTAG', 'G'),
					],
					'GO',
				),
			],
			callback: async (event) => {
				const act = ActionUtil.getStringWithVariables(event, 'act')
				if (act === 'GO') {
					await send(Library.sceneSelectionIndex, 0) // required for 'GO' with PREV/NEXT
				}
				const cmd = Library.action
				await send(cmd, act)
			},
		},
		[OtherActionId.SetGpioMode]: setter(send, {
			name: 'Set GPIO Mode',
			description: 'Configure the mode of a GPIO',
			options: [
				GetDropdown('Mode', 'mode', getGpioModes(), 'TGLNO'),
				GetDropdown('GPIO', 'gpio', getGpios(model.gpio), '1'),
			],
			path: (event) => ControlCommands.GpioMode(ActionUtil.getNumberWithVariables(event, 'gpio')),
			value: str('mode'),
		}),
		[OtherActionId.SetGpioState]: setter(send, {
			name: 'Set GPIO State',
			description: 'Set the state of a GPIO',
			options: [
				GetDropdown('Selection', 'sel', getGpios(model.gpio), '1'),
				GetOnOffToggleDropdown('state', 'State', true),
			],
			path: (event) => ControlCommands.GpioState(ActionUtil.getNumberWithVariables(event, 'sel')),
			value: num('state'),
		}),
		[OtherActionId.SaveNow]: {
			name: 'Save',
			description:
				'Save console data to internal flash. CAUTION: excessive writes to the internal flash memory can cause it to wear out.',
			options: [],
			callback: async () => {
				await send(Desk.saveNow, 1)
			},
		},
		[OtherActionId.SetSOF]: {
			name: 'Set SOF',
			description: 'Set Sends on Fader',
			options: [
				{
					type: 'checkbox',
					label: 'Toggle',
					id: 'toggle',
					default: false,
					tooltip: 'Toggle the Sends-on-fade state of a selected channel, aux, bus, main or matrix',
				},
				GetDropdown(
					'Channel',
					'channel',
					[
						{ id: 'current', label: 'Currently Selected Channel' },
						{ id: 'off', label: 'Off' },
						...state.namedChoices.channels,
						...state.namedChoices.auxes,
						...state.namedChoices.busses,
						...state.namedChoices.mains,
						...state.namedChoices.matrices,
					],
					'current',
				),
			],
			callback: async (event) => {
				const cmd = Desk.sendsOnFader
				const toggle = event.options.toggle
				const channel = ActionUtil.getStringWithVariables(event, 'channel')
				const channelIndex = ActionUtil.getStripIndexFromString(model, channel)
				const currentSelectedIndex = StateUtil.getNumberFromState(cmd, state) ?? 0

				/* explicitely use a string as argument. OSC Documentation:
				 * -1: sof active
				 *  0: sof not active
				 *  x: sof active on strip x
				 *
				 * +1 if an int is used
				 *
				 * When pressing on the console, the state is updated from the string the console sends,
				 * which is always lower by 1 compared to the integer
				 */
				if (toggle && channelIndex === currentSelectedIndex) {
					await send(cmd, 1)
				} else {
					await send(cmd, channelIndex + 1)
				}
			},
		},
		[OtherActionId.SetSelected]: {
			name: 'Set Selected',
			description: 'Set Selected Channel Strip',
			options: [
				GetDropdown('Channel', 'channel', [
					...state.namedChoices.channels,
					...state.namedChoices.auxes,
					...state.namedChoices.busses,
					...state.namedChoices.mains,
					...state.namedChoices.matrices,
				]),
			],
			callback: async (event) => {
				const channel = ActionUtil.getStringWithVariables(event, 'channel')
				const channelIndex = ActionUtil.getStripIndexFromString(model, channel)
				if (channelIndex <= 0) {
					self.logger?.warn(`Set Selected skipped: ${channel || 'no selection'} is not a strip`)
					return
				}
				await send(Desk.selectedIndex, channelIndex)
			},
		},
		////////////////////////////////////////////////////////////////
		// Light Controls
		////////////////////////////////////////////////////////////////
		[OtherActionId.SetLightIntensities]: {
			name: 'Set Light Intensities',
			description: 'Set the intensities of console lights. (leave empty for no change)',
			options: [
				{
					type: 'textinput',
					label: 'Lamp',
					id: 'lamp',
					default: '',
					useVariables: true,
					regex: Regex.PERCENT,
					tooltip: 'Lamp light intensity (0-100%)',
				},
				{
					type: 'textinput',
					label: 'Buttons',
					id: 'btns',
					default: '',
					useVariables: true,
					regex: Regex.PERCENT,
					tooltip: 'Button backlight intensity (0-100%)',
				},
				{
					type: 'textinput',
					label: 'Layer Buttons',
					id: 'leds',
					default: '',
					useVariables: true,
					regex: Regex.PERCENT,
					tooltip: 'Layer button LED intensity (5-100%)',
				},
				{
					type: 'textinput',
					label: 'Meters',
					id: 'meters',
					default: '',
					useVariables: true,
					regex: Regex.PERCENT,
					tooltip: 'Meter display intensity (0-100%)',
				},
				{
					type: 'textinput',
					label: 'Channel Color',
					id: 'rgbleds',
					default: '',
					useVariables: true,
					regex: Regex.PERCENT,
					tooltip: 'RGB LED color indicator intensity (0-100%)',
				},
				{
					type: 'textinput',
					label: 'Channel LCD',
					id: 'chlcds',
					default: '',
					useVariables: true,
					regex: Regex.PERCENT,
					tooltip: 'Channel LCD screen intensity (5-100%)',
				},
				{
					type: 'textinput',
					label: 'Channel LCD Contrast',
					id: 'chlcdctr',
					default: '',
					useVariables: true,
					regex: Regex.PERCENT,
					tooltip: 'Channel LCD screen contrast (0-100%)',
				},
				{
					type: 'textinput',
					label: 'Channel Strip LCD',
					id: 'chedit',
					default: '',
					useVariables: true,
					regex: Regex.PERCENT,
					tooltip: 'Channel edit strip LCD intensity (5-100%)',
				},
				{
					type: 'textinput',
					label: 'Touchscreen',
					id: 'main',
					default: '',
					useVariables: true,
					regex: Regex.PERCENT,
					tooltip: 'Main touchscreen intensity (5-100%)',
				},
				{
					type: 'textinput',
					label: 'Under Console',
					id: 'glow',
					default: '',
					useVariables: true,
					regex: Regex.PERCENT,
					tooltip: 'Under console ambient light intensity (0-100%)',
				},
				{
					type: 'textinput',
					label: 'Patch Panel',
					id: 'patch',
					default: '',
					useVariables: true,
					regex: Regex.PERCENT,
					tooltip: 'Patch panel light intensity (0-100%)',
				},
				...FadeDurationChoice(),
			],
			callback: async (event) => {
				const lightControls = [
					{ id: 'btns', cmd: Lights.buttons },
					{ id: 'leds', cmd: Lights.leds },
					{ id: 'meters', cmd: Lights.meters },
					{ id: 'rgbleds', cmd: Lights.colorLeds },
					{ id: 'chlcds', cmd: Lights.channelLcds },
					{ id: 'chlcdctr', cmd: Lights.channelLcdContrast },
					{ id: 'chedit', cmd: Lights.channelStrip },
					{ id: 'main', cmd: Lights.touchscreen },
					{ id: 'glow', cmd: Lights.underConsole },
					{ id: 'patch', cmd: Lights.patchPanel },
					{ id: 'lamp', cmd: Lights.lamp },
				] as const

				for (const control of lightControls) {
					const value = ActionUtil.getStringWithVariables(event, control.id)
					if (value !== undefined && value !== null && value !== '') {
						const intensity = parseFloat(value)
						if (!isNaN(intensity)) {
							const cmd = control.cmd
							ActionUtil.runTransition(cmd, control.id, event, state, self.transitions, intensity, false)
						}
					}
				}
			},
			subscribe: () => {
				ensureLoaded(Lights.buttons)
				ensureLoaded(Lights.leds)
				ensureLoaded(Lights.meters)
				ensureLoaded(Lights.colorLeds)
				ensureLoaded(Lights.channelLcds)
				ensureLoaded(Lights.channelLcdContrast)
				ensureLoaded(Lights.channelStrip)
				ensureLoaded(Lights.touchscreen)
				ensureLoaded(Lights.underConsole)
				ensureLoaded(Lights.patchPanel)
				ensureLoaded(Lights.lamp)
			},
			optionsToMonitorForSubscribe: [],
		},
	}

	return actions
}
