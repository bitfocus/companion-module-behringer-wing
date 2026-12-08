import {
	FixupBooleanOrVariablesValueToExpressions,
	FixupNumericOrVariablesValueToExpressions,
	type CompanionMigrationOptionValues,
	type CompanionStaticUpgradeScript,
	type CompanionStaticUpgradeResult,
	type ExpressionOrValue,
	type JsonValue,
} from '@companion-module/base'
import { consolePortDefault, variableRequestChunkSize, variableRequestChunkWait, type WingConfig } from './config.js'
import { foldLegacyMainDest } from './sends/legacy.js'

type OptionValue = ExpressionOrValue<JsonValue | undefined> | undefined

/**
 * Action number fields which were textinputs with variable support before v3.0.0 (API v1)
 */
const LegacyNumericTextInputs = [
	'session',
	'position',
	'marker',
	'index',
	'gain',
	'amount_m',
	'amount_ft',
	'amount_ms',
	'amount_samples',
	'sceneId',
]
// 'dim' is a dropdown on other actions, so only convert it where it was a number
const LegacyNumericDimActions = ['set-monitor-pfl-dim', 'talkback-monitor-dim', 'talkback-bus-dim']

/**
 * Convert the text of a legacy `useVariables` textinput into an expression (if it contains variables) or a plain value
 */
function legacyVariableTextToValue(raw: OptionValue, staticValue: OptionValue): OptionValue {
	if (raw === undefined || raw.isExpression) return raw
	const text = typeof raw.value === 'string' ? raw.value : typeof raw.value === 'number' ? String(raw.value) : ''
	if (text.trim() === '-oo') return { isExpression: false, value: -144 }
	const staticType = typeof staticValue?.value
	if (staticType === 'number') return FixupNumericOrVariablesValueToExpressions({ isExpression: false, value: text })
	if (staticType === 'boolean') return FixupBooleanOrVariablesValueToExpressions({ isExpression: false, value: text })
	if (!text.includes('$(')) return { isExpression: false, value: text }
	// Strings with variables: reuse the numeric helper, which turns them into a variable or parseVariables expression
	return FixupNumericOrVariablesValueToExpressions({ isExpression: false, value: text })
}

/**
 * Upgrade the options of a single action/feedback from the v2.3.x "Use Variables" layout to API v2 expressions.
 * Returns true if anything was changed.
 */
function upgradeLegacyVariableOptions(options: CompanionMigrationOptionValues, numericTextInputs: string[]): boolean {
	let changed = false

	// Fader delta percentage mode: the percentage was added directly to the dB value (delta = percent / 100)
	if (options.delta_use_percentage !== undefined) {
		if (options.delta_use_percentage?.value === true) {
			const useVariables = options.delta_use_variables?.value === true
			const percent = useVariables
				? legacyVariableTextToValue(options.delta_percent_variables, { isExpression: false, value: 0 })
				: options.delta_percent
			if (percent?.isExpression) {
				options.delta = { isExpression: true, value: `(${percent.value}) / 100` }
			} else {
				options.delta = { isExpression: false, value: Number(percent?.value ?? 0) / 100 }
			}
			delete options.delta_use_variables
			delete options.delta_variables
		}
		delete options.delta_use_percentage
		delete options.delta_percent
		delete options.delta_percent_variables
		changed = true
	}

	// Send source/destination variables
	if (options.send_src_dest_use_variables !== undefined) {
		if (options.send_src_dest_use_variables?.value === true) {
			options.src = legacyVariableTextToValue(options.send_src_variables, options.src)
			const dest = legacyVariableTextToValue(options.send_dest_variables, options.dest)
			options.dest = dest
			options.mainDest = dest
		}
		delete options.send_src_dest_use_variables
		delete options.send_src_variables
		delete options.send_dest_variables
		changed = true
	}

	// Generic "<id>_use_variables" / "<id>_variables" pairs
	for (const key of Object.keys(options)) {
		if (!key.endsWith('_use_variables')) continue
		const id = key.slice(0, -'_use_variables'.length)
		if (options[key]?.value === true) {
			options[id] = legacyVariableTextToValue(options[`${id}_variables`], options[id])
		}
		delete options[key]
		delete options[`${id}_variables`]
		changed = true
	}

	// Former numeric textinputs which may contain variables
	for (const id of numericTextInputs) {
		const value = options[id]
		if (value === undefined || value.isExpression || typeof value.value !== 'string') continue
		options[id] =
			value.value.trim() === '-oo'
				? { isExpression: false, value: -144 }
				: FixupNumericOrVariablesValueToExpressions(value)
		changed = true
	}

	return changed
}

/**
 * Turn a Set Channel EQ Parameter action into Set Channel EQ Model, which is all the old action ever sent.
 * @param options the old options; replaced in place by the channel and model, with Set Channel EQ Model's defaults
 * for values it cannot take
 */
function convertEqParameterOptions(options: CompanionMigrationOptionValues): void {
	const { channel, model } = options
	for (const key of Object.keys(options)) delete options[key]
	// Fixed ids rather than the live choices, so this conversion does not drift when the dropdowns change
	const models = ['STD', 'SOUL', 'E88', 'E84', 'F110', 'PULSAR', 'MACH']
	options.channel =
		channel?.isExpression || (typeof channel?.value === 'string' && channel.value !== '')
			? channel
			: { isExpression: false, value: '/ch/1' }
	options.model =
		model?.isExpression || (typeof model?.value === 'string' && models.includes(model.value))
			? model
			: { isExpression: false, value: 'STD' }
}

export const UpgradeScripts: CompanionStaticUpgradeScript<WingConfig>[] = [
	/*
	 * Place your upgrade scripts here
	 * Remember that once it has been added it cannot be removed!
	 */
	// Upgrade RecorderState feedback from advanced to boolean (v2.2.0)
	((_context, props): CompanionStaticUpgradeResult<WingConfig, undefined> => {
		const updatedFeedbacks = []

		for (const feedback of props.feedbacks) {
			if (feedback.feedbackId === 'recorder-state') {
				// Convert old advanced feedback with stateText option to new boolean feedback with state option
				updatedFeedbacks.push({
					...feedback,
					// Remove old stateText option and add new state option defaulting to 'REC'
					options: {
						state: { value: 'REC', isExpression: false as const },
					},
				})
			}
		}

		return {
			updatedConfig: {
				...props.config,
				fadeUpdateRate: props.config?.fadeUpdateRate ?? 50,
				statusPollUpdateRate: props.config?.statusPollUpdateRate ?? 3000,
				variableUpdateRate: props.config?.variableUpdateRate ?? 100,
				prefetchVariablesOnStartup: props.config?.prefetchVariablesOnStartup ?? true,
				startupVariableRequestChunkSize: props.config?.startupVariableRequestChunkSize ?? 10,
				startupVariableRequestChunkWait: props.config?.startupVariableRequestChunkWait ?? 100,
				requestTimeout: props.config?.requestTimeout ?? 20,
				panicOnLostRequest: props.config?.panicOnLostRequest ?? false,
				subscriptionInterval: props.config?.subscriptionInterval ?? 9000,
				enableOscForwarding: props.config?.enableOscForwarding ?? false,
				oscForwardingHost: props.config?.oscForwardingHost ?? '',
				oscForwardingPort: props.config?.oscForwardingPort ?? 0,
				debugMode: props.config?.debugMode ?? false,
			},
			updatedActions: [],
			updatedFeedbacks,
		}
	}) satisfies CompanionStaticUpgradeScript<WingConfig>,
	// Convert the v2.3.x "Use Variables" options to API v2 expressions (v3.0.0)
	((_context, props): CompanionStaticUpgradeResult<WingConfig, undefined> => {
		const updatedActions = []
		const updatedFeedbacks = []

		for (const action of props.actions) {
			let changed = false
			// Set SOF used to always turn SOF off when pressed for the selected strip, which is now only done with Toggle enabled
			if (action.actionId === 'set-sof') {
				action.options.toggle = { isExpression: false, value: true }
				changed = true
			}
			const numericIds = LegacyNumericDimActions.includes(action.actionId)
				? [...LegacyNumericTextInputs, 'dim']
				: LegacyNumericTextInputs
			if (upgradeLegacyVariableOptions(action.options, numericIds) || changed) updatedActions.push(action)
		}
		for (const feedback of props.feedbacks) {
			if (upgradeLegacyVariableOptions(feedback.options, [])) updatedFeedbacks.push(feedback)
		}

		return {
			updatedConfig: null,
			updatedActions,
			updatedFeedbacks,
		}
	}) satisfies CompanionStaticUpgradeScript<WingConfig>,
	// Single Send Destination option (v3.0.0)
	((_context, props): CompanionStaticUpgradeResult<WingConfig, undefined> => {
		return {
			updatedConfig: null,
			updatedActions: props.actions.filter((action) => foldLegacyMainDest(action.options)),
			updatedFeedbacks: props.feedbacks.filter((feedback) => foldLegacyMainDest(feedback.options)),
		}
	}) satisfies CompanionStaticUpgradeScript<WingConfig>,
	// Configurable console port (v3.0.0)
	((_context, props): CompanionStaticUpgradeResult<WingConfig, undefined> => {
		return {
			updatedConfig:
				props.config && props.config.consolePort === undefined
					? { ...props.config, consolePort: consolePortDefault }
					: null,
			updatedActions: [],
			updatedFeedbacks: [],
		}
	}) satisfies CompanionStaticUpgradeScript<WingConfig>,
	// Send Mute feedback reported the opposite state before v3.0.0. Swapping Mute and Unmute keeps existing buttons
	// as they were, including those where users ticked Invert as a workaround. An inverted expression gives the text of a
	// choice, as a number may be rejected by the dropdown.
	((_context, props): CompanionStaticUpgradeResult<WingConfig, undefined> => {
		const updatedFeedbacks = props.feedbacks.filter((feedback) => feedback.feedbackId === 'send-mute')
		for (const feedback of updatedFeedbacks) {
			const mute = feedback.options.mute
			feedback.options.mute = mute?.isExpression
				? { isExpression: true, value: `(${String(mute.value)}) == 0 ? '1' : '0'` }
				: { isExpression: false, value: mute?.value === '0' || mute?.value === 0 ? '1' : '0' }
		}
		return { updatedConfig: null, updatedActions: [], updatedFeedbacks }
	}) satisfies CompanionStaticUpgradeScript<WingConfig>,
	((_context, props): CompanionStaticUpgradeResult<WingConfig, undefined> => {
		const updatedActions = props.actions.filter((action) => action.actionId === 'set-channel-eq-parameter')
		for (const action of updatedActions) {
			action.actionId = 'set-channel-eq-type'
			convertEqParameterOptions(action.options)
		}
		return { updatedConfig: null, updatedActions, updatedFeedbacks: [] }
	}) satisfies CompanionStaticUpgradeScript<WingConfig>,
	// Mach EQ4 was stored as MACH, a model id the console ignores (v3.0.0)
	((_context, props): CompanionStaticUpgradeResult<WingConfig, undefined> => {
		const updatedActions = props.actions.filter((action) => {
			const model = action.options.model
			return action.actionId === 'set-channel-eq-type' && model?.isExpression === false && model.value === 'MACH'
		})
		for (const action of updatedActions) action.options.model = { isExpression: false, value: 'MACH4' }
		return { updatedConfig: null, updatedActions, updatedFeedbacks: [] }
	}) satisfies CompanionStaticUpgradeScript<WingConfig>,
	// The three Send Command actions became Send OSC (v3.0.0). Send Command with Number sent integers, so it keeps doing that.
	((_context, props): CompanionStaticUpgradeResult<WingConfig, undefined> => {
		const sendCommands: Record<string, { type: string; valueId?: string }> = {
			'send-command': { type: 'none' },
			'send-command-with-number': { type: 'int', valueId: 'num' },
			'send-command-with-string': { type: 'string', valueId: 'val' },
		}
		const updatedActions = props.actions.filter((action) => action.actionId in sendCommands)
		for (const action of updatedActions) {
			const { type, valueId } = sendCommands[action.actionId]
			const empty = { isExpression: false, value: '' }
			action.actionId = 'send-osc'
			action.options = {
				path: action.options.cmd ?? empty,
				type: { isExpression: false, value: type },
				value: (valueId && action.options[valueId]) || empty,
			}
		}
		return { updatedConfig: null, updatedActions, updatedFeedbacks: [] }
	}) satisfies CompanionStaticUpgradeScript<WingConfig>,
	// From of the Set Send actions became a multi-select (v3.0.0). Expressions stay: the actions read their text as a
	// comma-separated list.
	((_context, props): CompanionStaticUpgradeResult<WingConfig, undefined> => {
		const multiSource = ['set-send-fader', 'set-send-panorama', 'set-send-mute', 'set-send-tap']
		const updatedActions = props.actions.filter((action) => {
			const src = action.options.src
			return multiSource.includes(action.actionId) && src?.isExpression === false && typeof src.value === 'string'
		})
		for (const action of updatedActions) {
			action.options.src = { isExpression: false, value: [action.options.src!.value as string] }
		}
		return { updatedConfig: null, updatedActions, updatedFeedbacks: [] }
	}) satisfies CompanionStaticUpgradeScript<WingConfig>,
	// Global Main/Alt (v3.0.0): the action id lost its typo, and the feedback took the console's values (0 Main, 1 Alt)
	// instead of inverting them. Expressions are inverted too, so they keep selecting what they did. Choice ids are text,
	// so an inverted expression gives text rather than a number the dropdown may reject.
	((_context, props): CompanionStaticUpgradeResult<WingConfig, undefined> => {
		const updatedActions = props.actions.filter((action) => action.actionId === 'main-alt-swtich')
		for (const action of updatedActions) action.actionId = 'main-alt-switch'
		const updatedFeedbacks = props.feedbacks.filter((feedback) => feedback.feedbackId === 'main-alt-switch')
		for (const feedback of updatedFeedbacks) {
			const sel = feedback.options.sel
			feedback.options.sel = sel?.isExpression
				? { isExpression: true, value: `(${String(sel.value)}) == 0 ? '1' : '0'` }
				: { isExpression: false, value: sel?.value === '0' || sel?.value === 0 ? '1' : '0' }
		}
		return { updatedConfig: null, updatedActions, updatedFeedbacks }
	}) satisfies CompanionStaticUpgradeScript<WingConfig>,
	// Saved startup request limits outside the ranges measured in #368 lost replies on Linux or took longer than 10 s (v3.0.0)
	((_context, props): CompanionStaticUpgradeResult<WingConfig, undefined> => {
		const config = props.config
		const clamp = (value: number | undefined, range: { min: number; max: number }) =>
			value === undefined ? undefined : Math.min(range.max, Math.max(range.min, value))
		const chunkSize = clamp(config?.startupVariableRequestChunkSize, variableRequestChunkSize)
		const chunkWait = clamp(config?.startupVariableRequestChunkWait, variableRequestChunkWait)
		const changed =
			config &&
			(chunkSize !== config.startupVariableRequestChunkSize || chunkWait !== config.startupVariableRequestChunkWait)
		return {
			updatedConfig: changed
				? { ...config, startupVariableRequestChunkSize: chunkSize, startupVariableRequestChunkWait: chunkWait }
				: null,
			updatedActions: [],
			updatedFeedbacks: [],
		}
	}) satisfies CompanionStaticUpgradeScript<WingConfig>,
	// The "Native protocol (trial)" checkbox became the Protocol option (v3.0.0)
	((_context, props): CompanionStaticUpgradeResult<WingConfig, undefined> => {
		const config: (WingConfig & { nativeTrial?: boolean }) | null = props.config
		if (!config || config.nativeTrial === undefined) {
			return { updatedConfig: null, updatedActions: [], updatedFeedbacks: [] }
		}
		const { nativeTrial, ...rest } = config
		return {
			updatedConfig: nativeTrial ? { ...rest, protocol: 'native' } : rest,
			updatedActions: [],
			updatedFeedbacks: [],
		}
	}) satisfies CompanionStaticUpgradeScript<WingConfig>,
]
