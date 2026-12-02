import { beforeEach, describe, expect, it } from 'vitest'
import { MatrixActions } from '../matrix.js'
import { ChannelActions } from '../channel.js'
import { CardsActionId } from '../cards.js'
import { UsbPlayerActionId } from '../usbplayer.js'
import { IoActionId } from '../io.js'
import { OtherActionId } from '../other.js'
import { instant, setupActions, type ActionHarness } from './helpers.js'

describe('Matrix direct input actions', () => {
	let h: ActionHarness

	beforeEach(() => {
		h = setupActions()
	})

	it('toggles the direct input switch', async () => {
		await h.run(MatrixActions.MatrixDirectInOn, { sel: '/mtx/2', mute: '-1' })
		expect(h.fake.sent).toEqual([{ path: '/mtx/2/dir/on', value: -1 }])
	})

	// The switch is an 'on' flag like a send's, but 'Mute' is sent as on=1 without inverting
	it.fails('switches the direct input off when muting', async () => {
		await h.run(MatrixActions.MatrixDirectInOn, { sel: '/mtx/2', mute: '1' })
		expect(h.fake.sent).toEqual([{ path: '/mtx/2/dir/on', value: 0 }])
	})

	it('sets, adjusts from -oo and restores the direct input level', async () => {
		await h.run(MatrixActions.MatrixDirectInSetFader, { sel: '/mtx/1', level: -144, ...instant })
		await h.run(MatrixActions.MatrixDirectInStoreFader, { sel: '/mtx/1' })
		await h.run(MatrixActions.MatrixDirectInDeltaFader, { sel: '/mtx/1', delta: 5, ...instant })
		await h.run(MatrixActions.MatrixDirectInRecallFader, { sel: '/mtx/1', ...instant })
		expect(h.fake.sent).toEqual([
			{ path: '/mtx/1/dir/lvl', value: -144 },
			{ path: '/mtx/1/dir/lvl', value: -85 },
			{ path: '/mtx/1/dir/lvl', value: -144 },
		])
	})
})

describe('Other actions', () => {
	let h: ActionHarness

	beforeEach(() => {
		h = setupActions()
	})

	it('sets a channel EQ model and process order', async () => {
		await h.run(ChannelActions.SetChannelEqType, { channel: '/ch/4', model: 'STD' })
		await h.run(ChannelActions.SetChannelProcessOrder, { channel: '/ch/4', order: 'GEDI' })
		expect(h.fake.sent).toEqual([
			{ path: '/ch/4/eq/mdl', value: 'STD' },
			{ path: '/ch/4/proc', value: 'GEDI' },
		])
	})

	it('no longer offers Set Channel EQ Parameter, which Set EQ Band replaces', () => {
		expect(h.actions['set-channel-eq-parameter']).toBeUndefined()
	})

	it('moves a card to a position and jumps there', async () => {
		await h.run(CardsActionId.SetPosition, { card: '1', position: 60000 })
		expect(h.fake.sent).toEqual([
			{ path: '/cards/wlive/1/$ctl/stime', value: 60000 },
			{ path: '/cards/wlive/1/$ctl/gotomarker', value: 101 },
		])
	})

	it('controls the USB player and recorder', async () => {
		await h.run(UsbPlayerActionId.PlaybackAction, { action: 'PLAY' })
		await h.run(UsbPlayerActionId.SetRepeat, { repeat: true })
		await h.run(UsbPlayerActionId.SetRepeat, { repeat: false })
		await h.run(UsbPlayerActionId.RecordAction, { action: 'REC' })
		expect(h.fake.sent).toEqual([
			{ path: '/play/$action', value: 'PLAY' },
			{ path: '/play/repeat', value: 1 },
			{ path: '/play/repeat', value: 0 },
			{ path: '/rec/$action', value: 'REC' },
		])
	})

	it('toggles the global main/alt input switch', async () => {
		await h.run(IoActionId.MainAltSwitch, { sel: '-1' })
		expect(h.fake.sent).toEqual([{ path: '/io/altsw', value: -1 }])
	})

	it('sends raw commands with no, numeric and string arguments', async () => {
		await h.run(OtherActionId.SendCommand, { cmd: '/ch/1/mute' })
		await h.run(OtherActionId.SendCommandWithNumber, { cmd: '/ch/1/mute', num: '1' })
		await h.run(OtherActionId.SendCommandWithString, { cmd: '/ch/1/name', val: 'Vox' })
		expect(h.fake.sent).toEqual([
			{ path: '/ch/1/mute', value: undefined },
			{ path: '/ch/1/mute', value: 1 },
			{ path: '/ch/1/name', value: 'Vox' },
		])
	})
})
