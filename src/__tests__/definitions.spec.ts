import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { createFakeInstance } from './mock/instance.js'
import { diffFingerprints, fingerprint, type DefinitionSet } from './definition-fingerprints.js'
import { createActions } from '../actions/index.js'
import { createFeedbacks } from '../feedbacks/index.js'
import { getAllVariables } from '../variables/index.js'
import { createPresets } from '../presets/index.js'
import { WingModel } from '../models/types.js'

/**
 * Pins everything a user's saved config depends on (ids, option ids, defaults, labels, choices) as per-id hashes,
 * so refactors that should not change behaviour fail with the ids that drifted. Update with `vitest -u`.
 */
// DUMP_DEFINITIONS=1 yarn test writes the full JSON to the git-ignored definitions-dump/ to diff locally.

const models = [WingModel.Full, WingModel.Compact, WingModel.Rack]
const dumpDir = new URL('../../definitions-dump/', import.meta.url)

describe.each(models)('definitions for the %s desk', (model) => {
	it('are unchanged', async () => {
		const { desk, actionHooks, feedbackHooks } = createFakeInstance(model)
		const defs: DefinitionSet = {
			actions: createActions(desk, actionHooks),
			feedbacks: createFeedbacks(desk, feedbackHooks),
			variables: getAllVariables(desk.model),
			presets: createPresets(desk),
		}

		if (process.env.DUMP_DEFINITIONS) {
			mkdirSync(dumpDir, { recursive: true })
			for (const [kind, value] of Object.entries(defs)) {
				const json = JSON.stringify(value, (_key, v: unknown) => (typeof v === 'function' ? undefined : v), '\t')
				writeFileSync(new URL(`${model}-${kind}.json`, dumpDir), json + '\n')
			}
		}

		const file = new URL(`./__snapshots__/definitions/${model}.txt`, import.meta.url)
		const actual = fingerprint(defs)
		const stored = existsSync(file) ? readFileSync(file, 'utf8') : ''
		try {
			await expect(actual).toMatchFileSnapshot(file.pathname)
		} catch (error) {
			// Name what drifted before the raw text diff; order-only changes show up as a changed `<kind>` line.
			const { added, removed, changed } = diffFingerprints(stored, actual)
			expect({ added, removed, changed }).toEqual({ added: [], removed: [], changed: [] })
			throw error
		}
	})
})
