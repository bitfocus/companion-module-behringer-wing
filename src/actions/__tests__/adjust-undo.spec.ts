import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CompanionOptionValues } from '@companion-module/base'
import { CommonActions } from '../common.js'
import { MatrixActions } from '../matrix.js'
import { OscActionId } from '../osc.js'
import { instant, setupActions, type ActionHarness } from './helpers.js'

interface Family {
	name: string
	adjust: string
	undo: string
	target: CompanionOptionValues
	path: string
	deltaId: string
}

const families: Family[] = [
	{
		name: 'fader',
		adjust: CommonActions.DeltaFader,
		undo: CommonActions.UndoDeltaFader,
		target: { sel: '/ch/40' },
		path: '/ch/40/fdr',
		deltaId: 'delta',
	},
	{
		name: 'gain',
		adjust: CommonActions.DeltaGain,
		undo: CommonActions.UndoDeltaGain,
		target: { sel: '/ch/2' },
		path: '/ch/2/in/set/$g',
		deltaId: 'gain',
	},
	{
		name: 'panorama',
		adjust: CommonActions.DeltaPanorama,
		undo: CommonActions.UndoDeltaPanorama,
		target: { sel: '/bus/3' },
		path: '/bus/3/pan',
		deltaId: 'pan',
	},
	{
		name: 'send level',
		adjust: CommonActions.DeltaSendFader,
		undo: CommonActions.UndoDeltaSendFader,
		target: { src: '/ch/1', dest: '/bus/1' },
		path: '/ch/1/send/1/lvl',
		deltaId: 'delta',
	},
	{
		name: 'send panorama',
		adjust: CommonActions.DeltaSendPanorama,
		undo: CommonActions.UndoDeltaSendPanorama,
		target: { src: '/aux/1', dest: '/bus/2' },
		path: '/aux/1/send/2/pan',
		deltaId: 'delta',
	},
	{
		name: 'matrix direct input level',
		adjust: MatrixActions.MatrixDirectInDeltaFader,
		undo: MatrixActions.MatrixDirectInUndoDeltaFader,
		target: { sel: '/mtx/1' },
		path: '/mtx/1/dir/lvl',
		deltaId: 'delta',
	},
]

const byName = (name: string): Family => families.find((f) => f.name === name)!

describe('Undo after an Adjust that hit the range limit', () => {
	let h: ActionHarness

	beforeEach(() => {
		h = setupActions()
	})

	const adjust = async (f: Family, delta: number, fade = instant) =>
		h.run(f.adjust, { ...f.target, [f.deltaId]: delta, ...fade })
	const undo = async (f: Family) => h.run(f.undo, { ...f.target, ...instant })

	it.each([
		['fader', 3.7, 57, 10],
		['fader', -80, -15, -144],
		['gain', 40, 10, 45.5],
		['gain', 0, -10, -3],
		['panorama', 90, 20, 100],
		['panorama', -90, -30, -100],
		['send level', 3.7, 57, 10],
		['send level', -80, -15, -144],
		['send panorama', 95, 20, 100],
		['matrix direct input level', 0, 20, 10],
	])('%s at %d adjusted by %d stops at %d and Undo returns', async (name, start, delta, limit) => {
		const f = byName(name)
		h.fake.setDesk(f.path, start)
		await adjust(f, delta)
		await undo(f)
		expect(h.fake.sent.map((s) => s.value)).toEqual([limit, start])
	})

	it('keeps a move made between Adjust and Undo', async () => {
		const f = byName('fader')
		h.fake.setDesk(f.path, -10)
		await adjust(f, 30)
		h.fake.setDesk(f.path, 5)
		await undo(f)
		expect(h.fake.sent.map((s) => s.value)).toEqual([10, -15])
	})

	it('keeps Undo within the range after a move the other way', async () => {
		const f = byName('panorama')
		h.fake.setDesk(f.path, 90)
		await adjust(f, 20)
		h.fake.setDesk(f.path, -95)
		await undo(f)
		expect(h.fake.sent.map((s) => s.value)).toEqual([100, -100])
	})

	it('returns to -oo after an Adjust up from -oo', async () => {
		const f = byName('fader')
		h.fake.setDesk(f.path, -144)
		await adjust(f, 6)
		await undo(f)
		expect(h.fake.sent.map((s) => s.value)).toEqual([-84, -144])
	})

	describe('with a fade', () => {
		beforeEach(() => {
			vi.useFakeTimers()
		})
		afterEach(() => {
			vi.useRealTimers()
		})

		it('fades to the limit and Undo returns', async () => {
			const f = byName('panorama')
			h.fake.setDesk(f.path, 90)
			await adjust(f, 50, { ...instant, fadeDuration: 500 })
			vi.advanceTimersByTime(500)
			expect(h.fake.sent.at(-1)?.value).toBe(100)
			expect(h.fake.sent.every((s) => (s.value as number) <= 100)).toBe(true)

			await undo(f)
			expect(h.fake.sent.at(-1)?.value).toBe(90)
		})
	})
})

describe('Undo OSC Adjust after the console clamped the Adjust', () => {
	let h: ActionHarness

	beforeEach(() => {
		h = setupActions()
	})

	// The console answers a get with the value it kept, and reports that value again as a change event.
	const clampOnConsole = (max: number) =>
		h.fake.getAndWait.mockImplementation(async (path) => {
			const sent = h.fake.sent.filter((s) => s.path === path).at(-1)
			if (sent) h.fake.setDesk(path, Math.min(sent.value as number, max))
			return true
		})

	it('returns to the value before Adjust', async () => {
		h.fake.setDesk('/ch/40/fdr', 3.7)
		clampOnConsole(10)
		await h.run(OscActionId.AdjustOscValue, { path: '/ch/40/fdr', delta: 57 })
		h.fake.setDesk('/ch/40/fdr', 10)
		await h.run(OscActionId.UndoOscAdjust, { path: '/ch/40/fdr', ...instant })
		expect(h.fake.sent.at(-1)?.value).toBeCloseTo(3.7)
	})

	it('is shared with Undo Level Adjust', async () => {
		h.fake.setDesk('/ch/40/fdr', 3.7)
		clampOnConsole(10)
		await h.run(OscActionId.AdjustOscValue, { path: '/ch/40/fdr', delta: 57 })
		h.fake.setDesk('/ch/40/fdr', 10)
		await h.run(CommonActions.UndoDeltaFader, { sel: '/ch/40', ...instant })
		expect(h.fake.sent.at(-1)?.value).toBeCloseTo(3.7)
	})

	it('undoes the requested amount when the console does not answer', async () => {
		h.fake.setDesk('/ch/1/in/set/trim', 2)
		h.fake.getAndWait.mockResolvedValue(false)
		await h.run(OscActionId.AdjustOscValue, { path: '/ch/1/in/set/trim', delta: 1.5 })
		await h.run(OscActionId.UndoOscAdjust, { path: '/ch/1/in/set/trim', ...instant })
		expect(h.fake.sent.map((s) => s.value)).toEqual([3.5, 2])
	})
})
