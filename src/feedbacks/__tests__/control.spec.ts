import { describe, expect, it } from 'vitest'
import { FeedbackId } from '../utils.js'
import { WingModel } from '../../models/types.js'
import { createFakeInstance } from '../../__tests__/mock/instance.js'
import { getFeedback } from './helpers.js'

describe('GPIO State feedback', () => {
	it('follows the state of the selected GPIO', async () => {
		const fake = createFakeInstance()
		const fb = getFeedback(fake, FeedbackId.GpioState)
		fake.state.set('/$ctl/gpio/3/$state', [{ type: 'i', value: 1 }])
		expect(await fb.run({ sel: 3, state: 1 })).toBe(true)
		expect(await fb.run({ sel: 3, state: 0 })).toBe(false)
		expect(fake.ensureLoaded).toHaveBeenCalledWith('/$ctl/gpio/3/$state')
	})

	// The Compact has 2 GPIOs, but the feedback always offers 4
	it.fails('only offers the GPIOs the desk has', () => {
		const fb = getFeedback(createFakeInstance(WingModel.Compact), FeedbackId.GpioState)
		const sel = fb.definition.options.find((o) => o.id === 'sel')
		expect(sel && 'choices' in sel ? sel.choices.map((c) => c.id) : []).toEqual(['1', '2'])
	})
})

describe('Active Scene feedback', () => {
	it('matches the selected scene name against the active scene index', async () => {
		const fake = createFakeInstance()
		fake.state.sceneNameToIdMap = new Map([
			['Intro', 1],
			['Band', 2],
		])
		const fb = getFeedback(fake, FeedbackId.ActiveScene)
		fake.state.set('/$ctl/lib/$actidx', [{ type: 'i', value: 2 }])

		expect(await fb.run({ scene: 'Band' })).toBe(true)
		expect(await fb.run({ scene: 'Intro' })).toBe(false)
		expect(await fb.run({ scene: 'Unknown' })).toBe(false)
		expect(fake.subscriptions.getFeedbacks('/$ctl/lib/$actidx')).toEqual([FeedbackId.ActiveScene])
	})

	it('picks up scenes listed after the feedback was created', async () => {
		const fake = createFakeInstance()
		const fb = getFeedback(fake, FeedbackId.ActiveScene)
		fake.state.sceneNameToIdMap = new Map([['Late', 4]])
		fake.state.set('/$ctl/lib/$actidx', [{ type: 'i', value: 4 }])
		expect(await fb.run({ scene: 'Late' })).toBe(true)
	})

	it('is false while the active scene is unknown', async () => {
		const fake = createFakeInstance()
		fake.state.sceneNameToIdMap = new Map([['Intro', 1]])
		expect(await getFeedback(fake, FeedbackId.ActiveScene).run({ scene: 'Intro' })).toBe(false)
	})
})

describe('SOF Active feedback', () => {
	it.each([
		['off', 0],
		['/ch/12', 12],
		['/aux/1', 41],
		['/bus/16', 64],
		['/main/2', 66],
		['/mtx/3', 71],
	])('%s matches strip index %i', async (channel, index) => {
		const fake = createFakeInstance()
		const fb = getFeedback(fake, FeedbackId.SofActive)
		fake.state.set('/$ctl/$stat/sof', [{ type: 'i', value: index }])
		expect(await fb.run({ channel })).toBe(true)
		expect(await fb.run({ channel: '/ch/1' })).toBe(index === 1)
	})

	it('is false while the desk value is unknown, even for "off"', async () => {
		const fake = createFakeInstance()
		expect(await getFeedback(fake, FeedbackId.SofActive).run({ channel: 'off' })).toBe(false)
		expect(fake.ensureLoaded).toHaveBeenCalledWith('/$ctl/$stat/sof')
	})
})
