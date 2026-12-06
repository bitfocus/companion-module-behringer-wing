import type { CompanionFeedbackDefinitions, CompanionFeedbackInfo } from '@companion-module/base'
import { combineRgb } from '@companion-module/base'
import type { FeedbackSchema, InstanceBaseExt } from '../types.js'
import type { WingConfig } from '../config.js'
import { GetDropdown, getTextField } from '../choices/common.js'
import { getIdLabelPair } from '../choices/utils.js'
import * as ActionUtil from '../actions/utils.js'
import { StateUtil } from '../state/index.js'
import type { OscValue } from '../state/utils.js'
import { createFeedback, createValueFeedback, FeedbackId, getFeedbackContext } from './utils.js'

// Values arrive as float32, so an entered 0.1 must equal the stored 0.100000001
const RELATIVE_TOLERANCE = 1e-6

export function sameNumber(a: number, b: number): boolean {
	return Math.abs(a - b) <= RELATIVE_TOLERANCE * Math.max(1, Math.abs(a), Math.abs(b))
}

function compareNumbers(actual: number, comparison: string, expected: number): boolean {
	const equal = sameNumber(actual, expected)
	switch (comparison) {
		case 'eq':
			return equal
		case 'ne':
			return !equal
		case 'lt':
			return !equal && actual < expected
		case 'le':
			return equal || actual < expected
		case 'gt':
			return !equal && actual > expected
		case 'ge':
			return equal || actual > expected
		default:
			return false
	}
}

/**
 * Compare a stored value with what the user entered: as numbers when `entered` parses as one, else as text.
 * `contains` always compares text. Numeric-only comparisons with text, and anything with no stored value, are false.
 */
export function oscValueMatches(value: OscValue, comparison: string, entered: string): boolean {
	if (comparison === 'contains') return value.text?.includes(entered) ?? false
	const expected = entered.trim() === '' ? NaN : Number(entered)
	if (!isNaN(expected)) return value.number !== undefined && compareNumbers(value.number, comparison, expected)
	if (value.text === undefined) return false
	if (comparison === 'eq') return value.text === entered
	if (comparison === 'ne') return value.text !== entered
	return false
}

const pathField = getTextField('Path', 'path', '', 'A console path, e.g. /ch/1/fdr. The hash form /#… works too.')

type OscPath = { path: string }

export type OscFeedbackSchemas = {
	[FeedbackId.OscValueMatches]: FeedbackSchema<'boolean', OscPath & { comparison: string; value: string }>
	[FeedbackId.OscValue]: FeedbackSchema<'value', OscPath>
}

export function createOscFeedbacks(
	self: InstanceBaseExt<WingConfig>,
): CompanionFeedbackDefinitions<OscFeedbackSchemas> {
	const ctx = getFeedbackContext(self)
	const { state } = ctx

	// Warn once per feedback, not on every check
	const loggedWarnings = new Map<string, string>()
	const paths = (event: CompanionFeedbackInfo<Partial<OscPath>>): string[] => {
		const { path, warning } = ActionUtil.getOscPath(event)
		return warning ? [] : [path]
	}
	const warnInvalidPath = (event: CompanionFeedbackInfo<Partial<OscPath>>): void => {
		const { warning } = ActionUtil.getOscPath(event)
		if (warning && loggedWarnings.get(event.id) !== warning) self.logger?.warn(warning)
		if (warning) loggedWarnings.set(event.id, warning)
		else loggedWarnings.delete(event.id)
	}

	return {
		[FeedbackId.OscValueMatches]: createFeedback(ctx, {
			type: 'boolean',
			name: 'OSC Value Matches',
			description: 'React to the value at any console path compared to a number or text',
			options: [
				pathField,
				GetDropdown(
					'Comparison',
					'comparison',
					[
						getIdLabelPair('eq', 'Equal'),
						getIdLabelPair('ne', 'Not equal'),
						getIdLabelPair('lt', 'Less than'),
						getIdLabelPair('le', 'Less or equal'),
						getIdLabelPair('gt', 'Greater than'),
						getIdLabelPair('ge', 'Greater or equal'),
						getIdLabelPair('contains', 'Contains'),
					],
					'eq',
					'A number compares with the value in its units, anything else with its text. Less and greater only work with numbers.',
				),
				getTextField('Value', 'value', ''),
			],
			defaultStyle: { bgcolor: combineRgb(255, 0, 0), color: combineRgb(255, 255, 255) },
			paths,
			callback: (event, [path]) => {
				warnInvalidPath(event)
				if (path === undefined) return false
				return oscValueMatches(
					StateUtil.getOscValue(path, state),
					ActionUtil.getStringWithVariables(event, 'comparison'),
					ActionUtil.getStringWithVariables(event, 'value'),
				)
			},
		}),
		[FeedbackId.OscValue]: createValueFeedback(ctx, {
			type: 'value',
			name: 'OSC Value',
			description: 'The value at any console path: a number in its units, or text',
			options: [pathField],
			paths,
			callback: (event, [path]) => {
				warnInvalidPath(event)
				if (path === undefined) return null
				const value = StateUtil.getOscValue(path, state)
				return value.number ?? value.text ?? null
			},
		}),
	}
}
