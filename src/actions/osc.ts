import { createModuleLogger } from '@companion-module/base'
import type {
	CompanionActionDefinitions,
	CompanionActionInfo,
	CompanionInputFieldNumber,
	JsonValue,
} from '@companion-module/base'
import type { ActionSchema, ActionSchemaWithResult } from '../types.js'
import type { DeskContext } from '../desk-context.js'
import { FeedbackId } from '../feedbacks/utils.js'
import { fadeTo, getNumberWithVariables, getOscPath, getStringWithVariables, type WithOptions } from './utils.js'
import { getTextField } from '../choices/common.js'
import { FadeDurationChoice, type FadeOptions } from '../choices/fades.js'
import { StateUtil } from '../state/index.js'

const logger = createModuleLogger('Actions')

export enum OscActionId {
	SendOsc = 'send-osc',
	ReadOscValue = 'read-osc-value',
	SetOscValue = 'set-osc-value',
	AdjustOscValue = 'adjust-osc-value',
	UndoOscAdjust = 'undo-osc-adjust',
	StoreOscValue = 'store-osc-value',
	RestoreOscValue = 'restore-osc-value',
}

// Wide enough for any WING parameter; the console clamps, not the module.
const valueField = <K extends string>(
	label: string,
	id: K,
	def: number,
	tooltip: string,
): CompanionInputFieldNumber<K> => ({
	type: 'number',
	label,
	id,
	default: def,
	min: -1_000_000,
	max: 1_000_000,
	tooltip,
})

const OSC_ARGUMENT_TYPES = ['none', 'auto', 'int', 'float', 'string'] as const
export type OscArgumentType = (typeof OSC_ARGUMENT_TYPES)[number]

const isOscArgumentType = (type: string): type is OscArgumentType =>
	(OSC_ARGUMENT_TYPES as readonly string[]).includes(type)

export type EncodedOscArgument = { argument: number | string | undefined; preferFloat: boolean } | { warning: string }

/**
 * @param type the argument type, variables already resolved, so it can be any text
 * @param value the value text, variables already resolved
 * @returns the argument and float flag for `desk.osc.set`, or a warning if the type is unknown or the value does not fit it
 */
export function encodeOscArgument(type: string, value: string): EncodedOscArgument {
	if (!isOscArgumentType(type)) return { warning: `unknown argument type '${type}'` }
	switch (type) {
		case 'none':
			return { argument: undefined, preferFloat: false }
		case 'auto': {
			const text = value.trim()
			if (text === '') return { argument: undefined, preferFloat: false }
			const number = Number(text)
			return isNaN(number) ? { argument: value, preferFloat: false } : { argument: number, preferFloat: true }
		}
		case 'int': {
			const number = parseInt(value)
			return isNaN(number) ? { warning: `"${value}" is not a number` } : { argument: number, preferFloat: false }
		}
		case 'float': {
			const number = parseFloat(value)
			return isNaN(number) ? { warning: `"${value}" is not a number` } : { argument: number, preferFloat: true }
		}
		case 'string':
			return { argument: value, preferFloat: false }
		default:
			return type satisfies never
	}
}

type OscPath = { path: string }

export type OscActionSchemas = {
	[OscActionId.SendOsc]: ActionSchema<OscPath & { type: string; value: string }>
	[OscActionId.ReadOscValue]: ActionSchemaWithResult<OscPath, JsonValue>
	[OscActionId.SetOscValue]: ActionSchema<OscPath & { value: number } & FadeOptions>
	[OscActionId.AdjustOscValue]: ActionSchema<OscPath & { delta: number }>
	[OscActionId.UndoOscAdjust]: ActionSchema<OscPath & FadeOptions>
	[OscActionId.StoreOscValue]: ActionSchema<OscPath>
	[OscActionId.RestoreOscValue]: ActionSchema<OscPath & FadeOptions>
}

export function createOscActions(desk: DeskContext): CompanionActionDefinitions<OscActionSchemas> {
	const osc = desk.osc
	const transitions = desk.transitions

	const pathField = getTextField('Path', 'path', '', 'A numeric console path, e.g. /ch/1/fdr. It must start with /.')
	const subscription = {
		subscribe: (event: WithOptions<Partial<OscPath>>) => {
			const { path, warning } = getOscPath(event)
			if (!warning) void desk.osc.read(path)
		},
		optionsToMonitorForSubscribe: ['path' as const],
	}

	/** Runs `fn` with the event's path, or warns and skips the action when the path is invalid. */
	const withPath =
		<O extends Partial<OscPath>, T>(fn: (path: string, event: CompanionActionInfo<O>) => Promise<T>) =>
		async (event: CompanionActionInfo<O>): Promise<T | undefined> => {
			const { path, warning } = getOscPath(event)
			if (warning) {
				logger.warn(warning)
				return undefined
			}
			return fn(path, event)
		}

	const numberAt = async (path: string): Promise<number | undefined> => {
		const args = desk.state.get(path)
		// An event's int counts from 0 for a param that counts from 1; only a Get reply's text shows which it is.
		const loneInt = args?.length === 1 && args[0].type === 'i'
		const stored = loneInt ? undefined : StateUtil.getOscValue(path, desk.state).number
		if (stored !== undefined) return stored
		await desk.osc.read(path)
		return StateUtil.getOscValue(path, desk.state).number
	}
	// A slower answer to an earlier Adjust must not replace the change a later one recorded.
	const latestAdjust = new Map<string, symbol>()
	const noNumber = (action: string, path: string) => logger.warn(`${action} skipped: no number known for ${path}`)

	const actions: CompanionActionDefinitions<OscActionSchemas> = {
		[OscActionId.SendOsc]: {
			name: 'Send OSC',
			description: 'Send an OSC message to any console path.',
			options: [
				getTextField('Path', 'path', '', 'The OSC path, e.g. /ch/1/fdr. It must start with /.'),
				{
					type: 'dropdown',
					label: 'Argument Type',
					id: 'type',
					default: 'auto',
					disableAutoExpression: true,
					choices: [
						{ id: 'none', label: 'None (get)' },
						{ id: 'auto', label: 'Auto' },
						{ id: 'int', label: 'Integer' },
						{ id: 'float', label: 'Float' },
						{ id: 'string', label: 'String' },
					],
					tooltip: 'None asks the console for the value. Auto sends a number as a float and anything else as a string.',
				},
				{
					...getTextField('Value', 'value', ''),
					isVisibleExpression: `$(options:type) != 'none'`,
				},
			],
			callback: async (event) => {
				const { path, warning } = getOscPath(event)
				if (warning) {
					logger.warn(warning)
					return
				}
				const type = getStringWithVariables(event, 'type', 'auto')
				const encoded = encodeOscArgument(type, getStringWithVariables(event, 'value'))
				if ('warning' in encoded) {
					logger.warn(`Send OSC to ${path} skipped: ${encoded.warning}`)
					return
				}
				const { argument, preferFloat } = encoded
				if (argument === undefined) void osc.read(path)
				else if (preferFloat) osc.set(path, argument, { float: true })
				else osc.set(path, argument)
			},
		},
		[OscActionId.ReadOscValue]: {
			name: 'Read OSC Value',
			description: 'Get the value at any console path and return it as the action result.',
			options: [getTextField('Path', 'path', '', 'A console path, e.g. /ch/1/fdr. The hash form /#… works too.')],
			hasResult: true,
			callback: async (event): Promise<JsonValue> => {
				const { path, warning } = getOscPath(event)
				if (warning) {
					logger.warn(warning)
					return null
				}
				if (!(await desk.osc.read(path)) && !desk.state.mirrored) {
					logger.warn(`Read OSC Value: no answer for ${path}, returning the stored value`)
				}
				const value = StateUtil.getOscValue(path, desk.state)
				return value.number ?? value.text ?? null
			},
		},
		[OscActionId.SetOscValue]: {
			name: 'Set OSC Value',
			description: 'Set the number at any console path, with an optional fade.',
			options: [
				pathField,
				valueField('Value', 'value', 0, "In the parameter's own units, e.g. dB for /ch/1/fdr."),
				...FadeDurationChoice(),
			],
			callback: withPath(async (path, event) => {
				const state = desk.state
				const from = StateUtil.getOscValue(path, state).number
				fadeTo(path, event, state, transitions, from, getNumberWithVariables(event, 'value'), false)
			}),
			...subscription,
			learn: async (event) => {
				const { path, warning } = getOscPath(event)
				if (warning) return undefined
				const value = StateUtil.getOscValue(path, desk.state).number
				return value === undefined ? undefined : { value }
			},
		},
		[OscActionId.AdjustOscValue]: {
			name: 'Adjust OSC Value',
			description: 'Add an amount to the number at any console path.',
			options: [pathField, valueField('Amount', 'delta', 1, 'Added to the current value. Negative lowers it.')],
			callback: withPath(async (path, event) => {
				const current = await numberAt(path)
				if (current === undefined) return noNumber('Adjust OSC Value', path)
				const target = current + getNumberWithVariables(event, 'delta')
				const state = desk.state
				const adjust = Symbol()
				latestAdjust.set(path, adjust)
				transitions.run(path, current, target, 0)
				state.set(path, [{ type: 'f', value: target }])
				// The console clamps to a range the module does not know for an arbitrary path.
				await desk.osc.read(path)
				if (latestAdjust.get(path) !== adjust) return
				latestAdjust.delete(path)
				state.storeDelta(path, (StateUtil.getOscValue(path, state).number ?? target) - current)
			}),
			...subscription,
		},
		[OscActionId.UndoOscAdjust]: {
			name: 'Undo OSC Adjust',
			description: 'Undo the previous adjustment of the number at any console path.',
			options: [pathField, ...FadeDurationChoice()],
			callback: withPath(async (path, event) => {
				const current = await numberAt(path)
				if (current === undefined) return noNumber('Undo OSC Adjust', path)
				const state = desk.state
				const delta = state.restoreDelta(path)
				if (delta !== 0) fadeTo(path, event, state, transitions, current, current - delta, false)
			}),
			...subscription,
		},
		[OscActionId.StoreOscValue]: {
			name: 'Store OSC Value',
			description: 'Store the number at any console path for a later restore.',
			options: [pathField],
			callback: withPath(async (path) => {
				const current = await numberAt(path)
				if (current === undefined) return noNumber('Store OSC Value', path)
				StateUtil.storeValueWithKey(path, desk.state, current)
				desk.recheck(FeedbackId.ChangedSinceStored)
			}),
			...subscription,
		},
		[OscActionId.RestoreOscValue]: {
			name: 'Restore OSC Value',
			description: 'Restore the stored number at any console path, with an optional fade.',
			options: [pathField, ...FadeDurationChoice()],
			callback: withPath(async (path, event) => {
				const state = desk.state
				const stored = StateUtil.getValueFromKey(path, state)
				if (stored === undefined) return logger.warn(`Restore OSC Value skipped: nothing stored for ${path}`)
				fadeTo(path, event, state, transitions, StateUtil.getOscValue(path, state).number, stored, false)
				desk.recheck(FeedbackId.ChangedSinceStored)
			}),
			...subscription,
		},
	}

	return actions
}
