import { beforeEach, describe, expect, it } from 'vitest'
import { combineRgb } from '@companion-module/base'
import { FeedbackId } from '../utils.js'
import { consoleColorStyle } from '../strip-look.js'
import { createFakeInstance, type FakeInstance } from '../../__tests__/mock/instance.js'
import { getAdvancedFeedback, type AdvancedFeedbackRunner } from './helpers.js'

describe('Strip Look feedback', () => {
	let fake: FakeInstance
	let fb: AdvancedFeedbackRunner

	beforeEach(() => {
		fake = createFakeInstance()
		fb = getAdvancedFeedback(fake, FeedbackId.StripLook)
	})

	const setColor = (path: string, value: number) => fake.state.set(path, [{ type: 'i', value }])

	it("shows a channel's colour and name", async () => {
		setColor('/ch/1/$col', 9)
		fake.setDesk('/ch/1/$name', 'Kick')
		const style = await fb.run({ sel: '/ch/1', show: 'both' })
		expect(style.bgcolor).toBe(combineRgb(220, 20, 20))
		expect(style.text).toBe('Kick')
	})

	it.each([
		['/ch/40', '/ch/40/$col', '/ch/40/$name'],
		['/aux/8', '/aux/8/$col', '/aux/8/$name'],
		['/bus/16', '/bus/16/col', '/bus/16/name'],
		['/main/4', '/main/4/$col', '/main/4/$name'],
		['/mtx/8', '/mtx/8/$col', '/mtx/8/$name'],
		['/dca/16', '/dca/16/col', '/dca/16/name'],
	])('reads %s from %s and %s', async (sel, colorPath, namePath) => {
		setColor(colorPath, 7)
		fake.setDesk(namePath, 'Vox')
		const style = await fb.run({ sel, show: 'both' })
		expect(style).toEqual({ bgcolor: combineRgb(240, 220, 0), color: combineRgb(0, 0, 0), text: 'Vox' })
		expect(fake.subscriptions.getFeedbacks(colorPath)).toEqual([FeedbackId.StripLook])
		expect(fake.subscriptions.getFeedbacks(namePath)).toEqual([FeedbackId.StripLook])
	})

	it('applies only the colour or only the name, and subscribes only to that path', async () => {
		setColor('/ch/2/$col', 3)
		fake.setDesk('/ch/2/$name', 'Bass')

		expect(await fb.run({ sel: '/ch/2', show: 'color' })).toEqual({
			bgcolor: combineRgb(20, 40, 160),
			color: combineRgb(255, 255, 255),
		})
		expect(fake.subscriptions.getFeedbacks('/ch/2/$name')).toEqual([])

		expect(await fb.run({ sel: '/ch/2', show: 'name' }, { sel: '/ch/2', show: 'color' })).toEqual({ text: 'Bass' })
		expect(fake.subscriptions.getFeedbacks('/ch/2/$col')).toEqual([])
		expect(fake.subscriptions.getFeedbacks('/ch/2/$name')).toEqual([FeedbackId.StripLook])
	})

	it("sets only the background when text colour is off, keeping the button's own text colour", async () => {
		setColor('/ch/6/$col', 7)
		fake.setDesk('/ch/6/$name', 'Keys')
		expect(await fb.run({ sel: '/ch/6', show: 'both', textColor: false })).toEqual({
			bgcolor: combineRgb(240, 220, 0),
			text: 'Keys',
		})
	})

	it('follows a rename and a colour change on the console', async () => {
		setColor('/ch/3/$col', 5)
		fake.setDesk('/ch/3/$name', 'Gtr')
		await fb.run({ sel: '/ch/3', show: 'both' })

		setColor('/ch/3/$col', 9)
		fake.setDesk('/ch/3/$name', 'Lead Gtr')
		expect(await fb.run({ sel: '/ch/3', show: 'both' })).toMatchObject({
			bgcolor: combineRgb(220, 20, 20),
			text: 'Lead Gtr',
		})
	})

	it('leaves the button alone while the console has not reported the strip', async () => {
		expect(await fb.run({ sel: '/ch/4', show: 'both' })).toEqual({})
		expect(fake.ensureLoaded).toHaveBeenCalledWith('/ch/4/$col')
		expect(fake.ensureLoaded).toHaveBeenCalledWith('/ch/4/$name')
	})

	it('accepts a colour reported as a float', async () => {
		fake.setDesk('/ch/5/$col', 2)
		expect((await fb.run({ sel: '/ch/5', show: 'color' })).bgcolor).toBe(combineRgb(40, 100, 220))
	})
})

describe('consoleColorStyle', () => {
	const channels = (c: number) => [(c >> 16) & 0xff, (c >> 8) & 0xff, c & 0xff]
	const luminance = (c: number) => {
		const [r, g, b] = channels(c).map((v) => {
			const s = v / 255
			return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
		})
		return 0.2126 * r + 0.7152 * g + 0.0722 * b
	}
	const contrast = (a: number, b: number) => {
		const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
		return (hi + 0.05) / (lo + 0.05)
	}
	const indices = Array.from({ length: 18 }, (_, i) => i + 1)

	it('gives every console colour its own background', () => {
		const backgrounds = indices.map((i) => consoleColorStyle(i)?.bgcolor)
		expect(backgrounds).not.toContain(undefined)
		expect(new Set(backgrounds).size).toBe(18)
	})

	it.each(indices)('keeps text readable on colour %i (WCAG AA, 4.5:1)', (index) => {
		const style = consoleColorStyle(index)!
		expect(contrast(style.bgcolor, style.color)).toBeGreaterThanOrEqual(4.5)
	})

	it.each([
		[7, combineRgb(0, 0, 0)],
		[18, combineRgb(0, 0, 0)],
		[3, combineRgb(255, 255, 255)],
		[17, combineRgb(255, 255, 255)],
	])('uses dark text on light colours and light text on dark ones (%i)', (index, text) => {
		expect(consoleColorStyle(index)?.color).toBe(text)
	})

	it.each([0, 19, -1])('has no style for index %i', (index) => {
		expect(consoleColorStyle(index)).toBeUndefined()
	})
})
