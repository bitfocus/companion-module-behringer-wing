import type { WingTransitions } from '../handlers/transitions.js'
import type { WingState } from '../state/index.js'
import type { CompanionActionInfo, CompanionFeedbackInfo, OSCMetaArgument } from '@companion-module/base'
import type { Easing } from '../easings.js'
import * as StateUtils from '../state/utils.js'
import { ConfigurationCommands } from '../commands/config.js'

/**
 * Converts an option value to a string
 */
export function optionToString(val: unknown): string {
	if (typeof val === 'string') return val
	if (typeof val === 'number' || typeof val === 'boolean') return val.toString()
	if (val === undefined || val === null) return ''
	return JSON.stringify(val)
}

export function getNumber(action: CompanionActionInfo, key: string, defaultValue?: number): number {
	const rawVal = action.options[key]
	if (defaultValue !== undefined && rawVal === undefined) {
		return defaultValue
	}
	const val = Number(rawVal)
	if (isNaN(val)) {
		throw new Error(`Invalid option '${key}'`)
	}
	return val
}

const getAlgorithm = (action: CompanionActionInfo, key: string): Easing.algorithm | undefined => {
	const rawVal = action.options[key]
	if (rawVal === undefined) {
		return undefined
	}
	return rawVal as Easing.algorithm
}

const getCurve = (action: CompanionActionInfo, key: string): Easing.curve | undefined => {
	const rawVal = action.options[key]
	if (rawVal === undefined) {
		return undefined
	}
	return rawVal as Easing.curve
}

export function getString(action: CompanionActionInfo, key: string, defaultValue?: string): string {
	const rawVal = action.options[key]
	if (defaultValue !== undefined && rawVal === undefined) {
		return defaultValue
	}
	return rawVal as string
}

/**
 * Retrieves a string value from the provided event options. Variables and expressions are already resolved by Companion.
 *
 * @param event - The action or feedback event containing the options to extract the value from.
 * @param id - The identifier for the option to retrieve.
 * @param defaultValue - An optional default value to return if the result is undefined or empty.
 * @returns The resulting string
 */
export function getStringWithVariables(
	event: CompanionActionInfo | CompanionFeedbackInfo,
	id: string,
	defaultValue?: string,
): string {
	const res = event.options[id]
	return res === undefined ? (defaultValue ?? '') : optionToString(res)
}

/**
 * Retrieves a numeric value from the provided event options. Variables and expressions are already resolved by Companion.
 *
 * @param event - The action or feedback event containing the options to extract the value from.
 * @param id - The identifier for the option to retrieve.
 * @param defaultValue - An optional default value to return if the extracted value is invalid.
 * @returns The resulting number
 * @throws If the value is invalid and no default value is provided.
 */
export function getNumberWithVariables(
	event: CompanionActionInfo | CompanionFeedbackInfo,
	id: string,
	defaultValue?: number,
): number {
	const rawVal = event.options[id]
	if (rawVal === undefined) {
		if (defaultValue !== undefined) return defaultValue
		throw new Error(`Invalid option '${id}'`)
	}
	// Handle legacy -oo infinity representation
	if (rawVal === '-oo') return -144
	const res = Number(rawVal)
	if (isNaN(res)) {
		if (defaultValue !== undefined) return defaultValue
		throw new Error(`Invalid option '${id}'`)
	}
	return res
}

export function GetSendSourceDestinationFieldsWithVariables(event: CompanionActionInfo | CompanionFeedbackInfo): {
	src: string
	dest: string
} {
	return { src: getStringWithVariables(event, 'src'), dest: getStringWithVariables(event, 'dest') }
}

const SendNodeNames: Record<string, string> = {
	ch: 'Channel',
	aux: 'Aux',
	bus: 'Bus',
	main: 'Main',
	mtx: 'Matrix',
}

function describeSendNode(id: string): string {
	const [, type, num] = id.split('/')
	const name = SendNodeNames[type]
	return name && num ? `${name} ${num}` : id
}

/**
 * @returns A warning if the desk cannot send from `src` to `dest`, otherwise undefined.
 */
export function getInvalidSendWarning(src: string, dest: string): string | undefined {
	if (!src.startsWith('/main') || dest.startsWith('/mtx')) return undefined
	return `Send ${describeSendNode(src)} → ${describeSendNode(dest)} skipped: Main sources can only send to Matrices`
}

/**
 * Read a user-entered console path, with variables already resolved by Companion.
 * @returns The trimmed path, and a warning when it is empty or does not start with `/` (the hash form `/#…` passes).
 */
export function getOscPath(
	event: CompanionActionInfo | CompanionFeedbackInfo,
	id = 'path',
): { path: string; warning?: string } {
	const path = getStringWithVariables(event, id).trim()
	if (path.startsWith('/')) return { path }
	return { path, warning: path ? `OSC path "${path}" skipped: it must start with /` : 'OSC path skipped: it is empty' }
}

export function runTransition(
	cmd: string,
	valueId: string,
	action: CompanionActionInfo,
	state: WingState,
	transitions: WingTransitions,
	targetValue?: number,
	mapLinearToDb?: boolean,
): void {
	const current = StateUtils.getNumberFromState(cmd, state)
	const target = targetValue ?? getNumber(action, valueId)
	fadeTo(cmd, action, state, transitions, current, target, mapLinearToDb)
}

/**
 * Fades `cmd` from `from` to `to` with the action's fade options and stores `to` in the state right away.
 * Without a `from` the target is sent at once.
 * @throws If the action has no `fadeDuration` option.
 */
export function fadeTo(
	cmd: string,
	action: CompanionActionInfo,
	state: WingState,
	transitions: WingTransitions,
	from: number | undefined,
	to: number,
	mapLinearToDb?: boolean,
): void {
	transitions.run(
		cmd,
		from,
		to,
		getNumber(action, 'fadeDuration'),
		getAlgorithm(action, 'fadeAlgorithm'),
		getCurve(action, 'fadeType'),
		mapLinearToDb,
	)
	state.set(cmd, [{ type: 'f', value: to }])
}

/** Talkback assign path for a `/bus/N`, `/mtx/N` or `/main/N` destination, or undefined for any other. */
export function getTalkbackAssignCommand(talkback: string, destination: string): string | undefined {
	const match = /^\/(bus|mtx|main)\/(\d+)$/.exec(destination)
	if (!match) return undefined
	const num = Number(match[2])
	if (match[1] === 'bus') return ConfigurationCommands.TalkbackBusAssign(talkback, num)
	if (match[1] === 'mtx') return ConfigurationCommands.TalkbackMatrixAssign(talkback, num)
	return ConfigurationCommands.TalkbackMainAssign(talkback, num)
}

/**
 * Converts a `/$ctl/$stat/selidx` value to the 1..76 strip index that `getStripIndexFromString` uses.
 * @param arg The first OSC argument the desk sent for selidx
 * @returns The strip index; NaN if the value is not numeric
 */
export function getStripIndexFromSelidx(arg: OSCMetaArgument): number {
	const index = Number(arg.value)
	// The desk reports ints 0-based but takes them 1-based on Set
	return arg.type === 'i' ? index + 1 : index
}

export function getStripIndexFromString(sel: string): number {
	const channelIndex = -1
	if (sel === 'current') {
		return channelIndex
	} else if (sel == 'off') {
		return 0
	} else {
		// is a channel path, get channel type and index using regex
		const match = sel.match(/^\/(ch|aux|bus|main|mtx)\/(\d+)$/)
		if (match) {
			const channelType = match[1]
			const channelNumber = match[2] ? parseInt(match[2]) : 0
			switch (channelType) {
				case 'ch':
					return channelNumber
				case 'aux':
					return 40 + channelNumber // Aux channels start at 40
				case 'bus':
					return 48 + channelNumber // Bus channels start at 48
				case 'main':
					return 64 + channelNumber // Main channels start at 64
				case 'mtx':
					return 68 + channelNumber // Matrix channels start at 68
			}
		}
	}
	return 0
}

export function getStringFromStripIndex(index: number): string {
	if (index === -1) {
		return 'current'
	} else if (index === 0) {
		return 'off'
	} else if (index >= 1 && index <= 32) {
		return `/ch/${index}`
	} else if (index >= 40 && index <= 47) {
		return `/aux/${index - 40}`
	} else if (index >= 48 && index <= 63) {
		return `/bus/${index - 48}`
	} else if (index >= 64 && index <= 67) {
		return `/main/${index - 64}`
	} else if (index >= 68 && index <= 71) {
		return `/mtx/${index - 68}`
	}
	return ''
}
