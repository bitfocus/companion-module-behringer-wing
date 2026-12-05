import { describe, expect, it } from 'vitest'
import { WingModel } from '../../models/types.js'
import { setupActions } from './helpers.js'

// The definitions snapshot drops functions, so this pins which actions have learn and subscribe hooks.
describe.each(Object.values(WingModel))('Action hooks (%s)', (model) => {
	it('keep learn, subscribe and unsubscribe where they are', () => {
		const { actions } = setupActions(model)
		const hooks = Object.entries(actions).flatMap(([id, def]) => {
			if (!def) return []
			const h = def as { learn?: unknown; subscribe?: unknown; unsubscribe?: unknown }
			const present = (['learn', 'subscribe', 'unsubscribe'] as const).filter((k) => h[k] !== undefined)
			return present.length ? [`${id}: ${present.join(', ')}`] : []
		})
		expect(hooks).toMatchSnapshot()
	})
})
