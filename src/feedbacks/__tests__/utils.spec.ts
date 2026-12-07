import { beforeEach, describe, expect, it } from 'vitest'
import { captureLogs } from '../../__tests__/log-capture.js'
import type { CompanionBooleanFeedbackDefinition, CompanionValueFeedbackDefinition } from '@companion-module/base'
import { createFeedback, createValueFeedback, FeedbackId, getFeedbackContext, type Resolved } from '../utils.js'
import { callbackContext, createFakeInstance, feedbackEvent, type FakeInstance } from '../../__tests__/mock/instance.js'

const logs = captureLogs()

type Options = { sel?: string }

function resolveSel(options: Options): Resolved<{ strip: string }> {
	const sel = options.sel ?? ''
	return sel.startsWith('/ch/') ? { paths: [`${sel}/mute`], target: { strip: sel } } : { warning: `No strip ${sel}` }
}

describe('createFeedback with a resolver', () => {
	let fake: FakeInstance

	beforeEach(() => {
		fake = createFakeInstance()
	})

	function build(): CompanionBooleanFeedbackDefinition<Options> {
		return createFeedback(getFeedbackContext(fake.desk), {
			type: 'boolean',
			name: 'Test',
			options: [],
			defaultStyle: {},
			resolve: (event) => resolveSel(event.options),
			callback: (_event, target) => target.strip === '/ch/1',
		})
	}

	function event(options: Options, previous: Options | null = null, id = 'feedback-1') {
		return { ...feedbackEvent(FeedbackId.Mute, options, previous), id }
	}

	async function run(
		definition: CompanionBooleanFeedbackDefinition<Options>,
		options: Options,
		previous: Options | null = null,
		id?: string,
	) {
		return definition.callback(event(options, previous, id), callbackContext)
	}

	async function unsubscribe(definition: CompanionBooleanFeedbackDefinition<Options>, options: Options, id?: string) {
		await definition.unsubscribe?.(event(options, null, id), callbackContext)
	}

	it('subscribes the resolved paths and passes the target to the callback', async () => {
		expect(await run(build(), { sel: '/ch/1' })).toBe(true)
		expect(await run(build(), { sel: '/ch/2' }, null, 'feedback-2')).toBe(false)
		expect(fake.feedbackPaths.getFeedbacks('/ch/1/mute')).toEqual([FeedbackId.Mute])
		expect(fake.ensureLoaded).toHaveBeenCalledWith('/ch/1/mute')
	})

	describe('when the resolver warns', () => {
		const invalid = { sel: '/bus/1' }

		it('is false, subscribes nothing and warns', async () => {
			expect(await run(build(), invalid)).toBe(false)
			expect(fake.ensureLoaded).not.toHaveBeenCalled()
			expect(logs.warn).toHaveBeenCalledWith('No strip /bus/1')
		})

		it('warns once across repeated checks', async () => {
			const definition = build()
			await run(definition, invalid)
			await run(definition, invalid)
			expect(logs.warn).toHaveBeenCalledTimes(1)
		})

		it('does not warn again after the definitions are rebuilt', async () => {
			await run(build(), invalid)
			await run(build(), invalid)
			expect(logs.warn).toHaveBeenCalledTimes(1)
		})

		it('warns again after unsubscribe and resubscribe', async () => {
			const definition = build()
			await run(definition, invalid)
			await unsubscribe(definition, invalid)
			await run(definition, invalid)
			expect(logs.warn).toHaveBeenCalledTimes(2)
		})

		it('warns again when the warning changes', async () => {
			const definition = build()
			await run(definition, invalid)
			await run(definition, { sel: '/bus/2' }, invalid)
			expect(logs.warn).toHaveBeenCalledTimes(2)
			expect(logs.warn).toHaveBeenLastCalledWith('No strip /bus/2')
		})

		it('warns again after the target resolved in between', async () => {
			const definition = build()
			await run(definition, invalid)
			await run(definition, { sel: '/ch/1' }, invalid)
			await run(definition, invalid, { sel: '/ch/1' })
			expect(logs.warn).toHaveBeenCalledTimes(2)
		})

		it('warns once per feedback instance', async () => {
			const definition = build()
			await run(definition, invalid, null, 'feedback-1')
			await run(definition, invalid, null, 'feedback-2')
			expect(logs.warn).toHaveBeenCalledTimes(2)
		})

		it('drops the old subscription when the options stop resolving', async () => {
			const definition = build()
			await run(definition, { sel: '/ch/1' })
			await run(definition, invalid, { sel: '/ch/1' })
			expect(fake.feedbackPaths.getFeedbacks('/ch/1/mute')).toEqual([])
		})
	})

	it('gives a value feedback null when the resolver warns', async () => {
		const definition: CompanionValueFeedbackDefinition<Options> = createValueFeedback(getFeedbackContext(fake.desk), {
			type: 'value',
			name: 'Test',
			options: [],
			resolve: (event) => resolveSel(event.options),
			callback: (_event, target) => target.strip,
		})
		expect(await definition.callback(event({ sel: '/ch/3' }), callbackContext)).toBe('/ch/3')
		expect(await definition.callback(event({ sel: '/bus/1' }), callbackContext)).toBeNull()
	})
})
