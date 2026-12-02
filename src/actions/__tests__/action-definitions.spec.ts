import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { WingModel } from '../../models/types.js'
import { setupActions } from './helpers.js'

// Saved buttons reference action and option ids, so any change here needs an upgrade script.
// The full option definition (choices, ranges, expressions) is reduced to a hash to keep the snapshot readable.
const hash = (value: unknown): string => createHash('sha1').update(JSON.stringify(value)).digest('hex').slice(0, 12)

describe.each(Object.values(WingModel))('Action definitions (%s)', (model) => {
	it('keep ids, names, options and hooks', () => {
		const { actions } = setupActions(model)
		const summary = Object.entries(actions).map(([id, def]) => {
			if (!def) return { id, defined: false }
			const hooks = def as { learn?: unknown; subscribe?: unknown; unsubscribe?: unknown }
			return {
				id,
				name: def.name,
				description: def.description,
				options: def.options.map((o) => ({
					id: o.id,
					type: o.type,
					label: o.label,
					default: 'default' in o ? o.default : undefined,
					hash: hash(o),
				})),
				learn: hooks.learn !== undefined,
				subscribe: hooks.subscribe !== undefined,
				unsubscribe: hooks.unsubscribe !== undefined,
				optionsToMonitorForSubscribe: def.optionsToMonitorForSubscribe,
			}
		})
		expect(summary).toMatchSnapshot()
	})
})
