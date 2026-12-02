import { describe, expect, it } from 'vitest'
import { createFakeInstance } from './mock/instance.js'
import { createActions } from '../actions/index.js'
import { GetFeedbacksList } from '../feedbacks/index.js'
import { getAllVariables } from '../variables/index.js'
import { GetPresets } from '../presets/index.js'
import { WingModel } from '../models/types.js'

/**
 * Pins everything a user's saved config depends on (ids, option ids, defaults, labels, choices),
 * so refactors that should not change behaviour show any drift as a snapshot diff.
 * Callbacks are dropped; only the serialisable shape is compared.
 */
function serialise(value: unknown): string {
	return JSON.stringify(value, (_key, v: unknown) => (typeof v === 'function' ? undefined : v), '\t') + '\n'
}

const models = [WingModel.Full, WingModel.Compact, WingModel.Rack]

describe.each(models)('definitions for the %s desk', (model) => {
	const { self } = createFakeInstance(model)
	const file = (kind: string) => `./__snapshots__/definitions/${model}-${kind}.json`

	it('actions are unchanged', async () => {
		await expect(serialise(createActions(self))).toMatchFileSnapshot(file('actions'))
	})

	it('feedbacks are unchanged', async () => {
		await expect(serialise(GetFeedbacksList(self))).toMatchFileSnapshot(file('feedbacks'))
	})

	it('variables are unchanged', async () => {
		await expect(serialise(getAllVariables(self.model))).toMatchFileSnapshot(file('variables'))
	})

	it('presets are unchanged', async () => {
		await expect(serialise(GetPresets(self))).toMatchFileSnapshot(file('presets'))
	})
})
