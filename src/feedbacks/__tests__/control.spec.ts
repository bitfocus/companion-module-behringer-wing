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
		expect(fake.feedbackPaths.getFeedbacks('/$ctl/lib/$actidx')).toEqual([FeedbackId.ActiveScene])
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

describe('Strip Selected feedback', () => {
	// Desk pushes are 0-based ints; Set and the select action use 1..76
	it.each([
		['/ch/1', 0],
		['/ch/40', 39],
		['/aux/1', 40],
		['/aux/8', 47],
		['/bus/1', 48],
		['/bus/16', 63],
		['/main/1', 64],
		['/main/4', 67],
		['/mtx/1', 68],
		['/mtx/8', 75],
	])('%s is selected when the desk reports index %i', async (channel, deskIndex) => {
		const fake = createFakeInstance()
		const fb = getFeedback(fake, FeedbackId.StripSelected)
		fake.state.set('/$ctl/$stat/selidx', [{ type: 'i', value: deskIndex }])
		expect(await fb.run({ channel })).toBe(true)
		expect(await fb.run({ channel: channel === '/ch/2' ? '/ch/3' : '/ch/2' })).toBe(false)
	})

	it('reads the 1-based text of a Get reply', async () => {
		const fake = createFakeInstance()
		const fb = getFeedback(fake, FeedbackId.StripSelected)
		fake.state.set('/$ctl/$stat/selidx', [
			{ type: 's', value: '10' },
			{ type: 'f', value: 0.5 },
			{ type: 'i', value: 9 },
		])
		expect(await fb.run({ channel: '/ch/10' })).toBe(true)
		expect(await fb.run({ channel: '/ch/9' })).toBe(false)
	})

	it('is false while the selection is unknown, and asks the desk for it', async () => {
		const fake = createFakeInstance()
		expect(await getFeedback(fake, FeedbackId.StripSelected).run({ channel: '/ch/1' })).toBe(false)
		expect(fake.ensureLoaded).toHaveBeenCalledWith('/$ctl/$stat/selidx')
	})

	it('re-checks every Strip Selected button when the selection changes', async () => {
		const fake = createFakeInstance()
		const fb = getFeedback(fake, FeedbackId.StripSelected)
		await fb.run({ channel: '/ch/1' }, null, 'button-1')
		await fb.run({ channel: '/bus/3' }, null, 'button-2')
		expect(fake.feedbackPaths.getFeedbacks('/$ctl/$stat/selidx')).toEqual([FeedbackId.StripSelected])
	})
})
