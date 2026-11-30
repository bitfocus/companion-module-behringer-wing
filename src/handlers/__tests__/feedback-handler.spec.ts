import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FeedbackHandler } from '../feedback-handler.js'
import { FeedbackId } from '../../feedbacks/utils.js'
import { oscMsg } from './helpers.js'

describe('FeedbackHandler', () => {
	let handler: FeedbackHandler
	let checks: string[][]

	const receive = (...paths: string[]) => handler.processMessage(new Set(paths.map((p) => oscMsg(p, 1))))
	const checked = () => checks.filter((c) => c.length > 0)

	beforeEach(() => {
		vi.useFakeTimers()
		handler = new FeedbackHandler()
		checks = []
		handler.on('check-feedbacks', (ids: string[]) => checks.push(ids))
		handler.subscriptions!.subscribe('/ch/1/mute', 'fb-a', FeedbackId.Mute)
		handler.subscriptions!.subscribe('/ch/1/mute', 'fb-b', FeedbackId.Mute)
		handler.subscriptions!.subscribe('/ch/1/$solo', 'fb-c', FeedbackId.Solo)
	})

	afterEach(() => {
		vi.clearAllTimers()
		vi.useRealTimers()
	})

	it('checks the feedback types subscribed to an incoming path, without duplicates', () => {
		receive('/ch/1/mute')
		expect(checked()).toEqual([[FeedbackId.Mute]])
	})

	it('ignores paths no feedback is subscribed to', async () => {
		receive('/ch/2/mute', '/bus/1/mute')
		await vi.advanceTimersByTimeAsync(1000)
		expect(checked()).toEqual([])
	})

	it('collects changes arriving within the debounce window into one check', async () => {
		receive('/ch/1/mute')
		await vi.advanceTimersByTimeAsync(50)
		receive('/ch/1/$solo')
		receive('/ch/1/mute')
		await vi.advanceTimersByTimeAsync(100)

		expect(checked()).toEqual([[FeedbackId.Mute], [FeedbackId.Solo, FeedbackId.Mute]])
	})

	it('keeps checking at least every 500 ms during continuous traffic', async () => {
		for (let t = 0; t < 1000; t += 50) {
			receive('/ch/1/$solo')
			await vi.advanceTimersByTimeAsync(50)
		}
		expect(checked().length).toBeGreaterThanOrEqual(3)
	})

	it('stops checking a feedback once it is unsubscribed', async () => {
		handler.subscriptions!.unsubscribe('/ch/1/$solo', 'fb-c')
		receive('/ch/1/$solo')
		await vi.advanceTimersByTimeAsync(1000)
		expect(checked()).toEqual([])
	})

	describe('startPolling', () => {
		it('requests every polled path', () => {
			const polls: string[][] = []
			handler.on('poll-request', (paths: string[]) => polls.push(paths))
			handler.subscriptions!.subscribePoll('/$ctl/lib/$actidx')
			handler.subscriptions!.subscribePoll('/cfg/talk/A/B1')

			handler.startPolling()
			expect(polls).toEqual([['/$ctl/lib/$actidx', '/cfg/talk/A/B1']])
		})

		it('emits nothing when there is nothing to poll', () => {
			const poll = vi.fn()
			handler.on('poll-request', poll)
			handler.startPolling()
			expect(poll).not.toHaveBeenCalled()
		})
	})
})
