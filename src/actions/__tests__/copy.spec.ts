import { beforeEach, describe, expect, it } from 'vitest'
import { captureLogs } from '../../__tests__/log-capture.js'
import { CopyActions } from '../copy.js'
import { Desk } from '../../commands/control.js'
import { setupActions, type ActionHarness } from './helpers.js'

const logs = captureLogs()

describe('Copy and paste with the selected strip', () => {
	let h: ActionHarness
	let nodes: Record<string, string>

	const select = (index: number) => h.fake.state.set(Desk.selectedIndex, [{ type: 'i', value: index - 1 }])

	beforeEach(() => {
		h = setupActions()
		nodes = { '/ch/3/eq': 'on=1,lg=2.5,', '/ch/3/dyn': 'on=0,thr=-20,', '/bus/1/eq': 'on=1,' }
		h.fake.osc.readNode.mockImplementation(async (path) => nodes[path])
	})

	it('pastes the sections copied from the selected strip onto the strip selected later', async () => {
		select(3)
		await h.run(CopyActions.CopySelectedStripSettings, { sections: ['eq', 'dyn'] })
		select(5)
		await h.run(CopyActions.PasteStripSettingsToSelected)

		expect(h.fake.osc.read).toHaveBeenCalledWith(Desk.selectedIndex)
		expect(h.fake.sent).toEqual([
			{ path: '/ch/5/eq', value: 'on=1,lg=2.5' },
			{ path: '/ch/5/dyn', value: 'on=0,thr=-20' },
		])
	})

	it('pastes the same settings again onto each further selected strip', async () => {
		select(3)
		await h.run(CopyActions.CopySelectedStripSettings, { sections: ['eq'] })
		select(5)
		await h.run(CopyActions.PasteStripSettingsToSelected)
		select(6)
		await h.run(CopyActions.PasteStripSettingsToSelected)

		expect(h.fake.sent).toEqual([
			{ path: '/ch/5/eq', value: 'on=1,lg=2.5' },
			{ path: '/ch/6/eq', value: 'on=1,lg=2.5' },
		])
	})

	it('copies the sections the selected strip has and warns about the rest', async () => {
		select(49)
		await h.run(CopyActions.CopySelectedStripSettings, { sections: ['eq', 'gate'] })
		select(50)
		await h.run(CopyActions.PasteStripSettingsToSelected)

		expect(logs.warn).toHaveBeenCalledWith(expect.stringContaining('/bus/1 has no Gate'))
		expect(h.fake.sent).toEqual([{ path: '/bus/2/eq', value: 'on=1' }])
	})

	it('warns and sends nothing when pasting before anything was copied', async () => {
		select(5)
		await h.run(CopyActions.PasteStripSettingsToSelected)

		expect(logs.warn).toHaveBeenCalledWith(expect.stringContaining('nothing copied'))
		expect(h.fake.sent).toEqual([])
	})

	it('skips pasting onto a strip of another type with a warning', async () => {
		select(3)
		await h.run(CopyActions.CopySelectedStripSettings, { sections: ['eq'] })
		select(49)
		await h.run(CopyActions.PasteStripSettingsToSelected)

		expect(logs.warn).toHaveBeenCalledWith(expect.stringContaining('/bus/1'))
		expect(h.fake.sent).toEqual([])
	})

	it('copies nothing from a stale selection when the console does not answer the selected strip', async () => {
		select(3)
		h.fake.osc.read.mockResolvedValueOnce(false)
		await h.run(CopyActions.CopySelectedStripSettings, { sections: ['eq'] })
		select(5)
		await h.run(CopyActions.PasteStripSettingsToSelected)

		expect(logs.warn).toHaveBeenCalledWith(expect.stringContaining('the console did not answer the selected strip'))
		expect(h.fake.osc.readNode).not.toHaveBeenCalled()
		expect(h.fake.sent).toEqual([])
	})

	it('pastes nothing onto a stale selection when the console does not answer the selected strip', async () => {
		select(3)
		await h.run(CopyActions.CopySelectedStripSettings, { sections: ['eq'] })
		select(5)
		h.fake.osc.read.mockResolvedValueOnce(false)
		await h.run(CopyActions.PasteStripSettingsToSelected)

		expect(logs.warn).toHaveBeenCalledWith(expect.stringContaining('the console did not answer the selected strip'))
		expect(h.fake.sent).toEqual([])
	})

	it('names the raw value when the selected strip is unknown', async () => {
		select(77)
		await h.run(CopyActions.CopySelectedStripSettings, { sections: ['eq'] })

		expect(logs.warn).toHaveBeenCalledWith(expect.stringContaining('the selected strip 76 is unknown'))
		expect(h.fake.osc.readNode).not.toHaveBeenCalled()
	})

	it('keeps nothing when the selected strip has none of the sections', async () => {
		select(49)
		await h.run(CopyActions.CopySelectedStripSettings, { sections: ['gate'] })
		select(50)
		await h.run(CopyActions.PasteStripSettingsToSelected)

		expect(logs.warn).toHaveBeenCalledWith(expect.stringContaining('nothing copied'))
		expect(h.fake.sent).toEqual([])
	})

	it('forgets the earlier copy when the console does not answer a later one', async () => {
		select(3)
		await h.run(CopyActions.CopySelectedStripSettings, { sections: ['eq'] })
		select(4)
		await h.run(CopyActions.CopySelectedStripSettings, { sections: ['eq'] })
		select(5)
		await h.run(CopyActions.PasteStripSettingsToSelected)

		expect(logs.warn).toHaveBeenCalledWith(expect.stringContaining('no answer for /ch/4/eq'))
		expect(logs.warn).toHaveBeenCalledWith(expect.stringContaining('nothing copied'))
		expect(h.fake.sent).toEqual([])
	})
})

describe('Copy Strip Settings', () => {
	it('copies the sections to the strips of the same type and skips the others with a warning', async () => {
		const h = setupActions()
		h.fake.osc.readNode.mockImplementation(async (path) => (path === '/ch/3/eq' ? 'on=1,lg=2.5,' : undefined))
		await h.run(CopyActions.CopyStripSettings, { sections: ['eq'], src: '/ch/3', dest: ['/ch/3', '/ch/4', '/bus/1'] })

		expect(logs.warn).toHaveBeenCalledWith(expect.stringContaining('skipped /bus/1'))
		expect(h.fake.sent).toEqual([{ path: '/ch/4/eq', value: 'on=1,lg=2.5' }])
	})
})
