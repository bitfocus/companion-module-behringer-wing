import { describe, expect, it } from 'vitest'
import { createFakeInstance } from './mock/instance.js'
import { createActions } from '../actions/index.js'
import { createFeedbacks } from '../feedbacks/index.js'
import { WingModel } from '../models/types.js'

interface Field {
	id: string
	isVisibleExpression?: string
	disableAutoExpression?: boolean
}

/**
 * Companion only evaluates `isVisibleExpression` correctly against fields that can't be switched to expression mode,
 * so every field a visibility rule reads must set `disableAutoExpression`.
 */
describe.each([WingModel.Full, WingModel.Compact, WingModel.Rack])('visibility rules on the %s desk', (model) => {
	const { desk, actionHooks, feedbackHooks } = createFakeInstance(model)
	const definitions = { action: createActions(desk, actionHooks), feedback: createFeedbacks(desk, feedbackHooks) }
	const cases: [string, string, string, boolean | undefined][] = []
	for (const [kind, defs] of Object.entries(definitions)) {
		for (const [defId, def] of Object.entries(defs)) {
			const options = (def as { options?: Field[] } | undefined)?.options ?? []
			const byId = new Map(options.map((o) => [o.id, o]))
			for (const option of options) {
				for (const [, ref] of option.isVisibleExpression?.matchAll(/\$\(options:([^)]+)\)/g) ?? []) {
					cases.push([`${kind} ${defId}`, option.id, ref, byId.get(ref)?.disableAutoExpression])
				}
			}
		}
	}

	it('find some rules to check', () => {
		expect(cases.length).toBeGreaterThan(0)
	})

	it.each(cases)('%s: %s reads %s, which has disableAutoExpression', (_def, _field, _ref, disabled) => {
		expect(disabled).toBe(true)
	})
})
