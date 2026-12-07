import { beforeEach, describe, expect, it } from 'vitest'
import { CommonActions } from '../common.js'
import { instant, setupActions, type ActionHarness } from './helpers.js'

describe('Send actions', () => {
	let h: ActionHarness

	beforeEach(() => {
		h = setupActions()
	})

	describe('Set Send Level', () => {
		it.each([
			['/ch/1', '/bus/2', '/ch/1/send/2/lvl'],
			['/ch/1', '/mtx/3', '/ch/1/send/MX3/lvl'],
			['/ch/1', '/main/1', '/ch/1/main/1/lvl'],
			['/aux/4', '/bus/16', '/aux/4/send/16/lvl'],
			['/aux/4', '/main/2', '/aux/4/main/2/lvl'],
			['/bus/5', '/bus/6', '/bus/5/send/6/lvl'],
			['/bus/5', '/mtx/1', '/bus/5/send/MX1/lvl'],
			['/bus/5', '/main/4', '/bus/5/main/4/lvl'],
			['/main/1', '/mtx/8', '/main/1/send/MX8/lvl'],
		])('sends from %s to %s', async (src, dest, path) => {
			await h.run(CommonActions.SetSendFader, { src, dest, level: -6, ...instant })
			expect(h.fake.sent).toEqual([{ path, value: -6 }])
		})

		it.each([
			['/main/1', '/bus/1'],
			['/main/2', '/main/1'],
		])('warns and sends nothing for the invalid send %s → %s', async (src, dest) => {
			await h.run(CommonActions.SetSendFader, { src, dest, level: -6, ...instant })
			expect(h.fake.sent).toEqual([])
			expect(h.fake.logger.warn).toHaveBeenCalledTimes(1)
			expect(h.fake.logger.warn.mock.calls[0][0]).toContain('skipped: no such send')
		})

		it('does not request an invalid send from the desk when subscribed', async () => {
			await h.subscribe(CommonActions.SetSendFader, { src: '/main/1', dest: '/bus/1' })
			expect(h.fake.ensureLoaded).not.toHaveBeenCalled()
		})
	})

	describe('Set Send Tap', () => {
		it.each([
			['/ch/1', '/bus/2', 'PRE', '/ch/1/send/2/mode', 'PRE'],
			['/ch/1', '/bus/2', 'GRP', '/ch/1/send/2/mode', 'GRP'],
			['/aux/3', '/mtx/4', 'POST', '/aux/3/send/MX4/mode', 'POST'],
			['/ch/5', '/main/1', 'PRE', '/ch/5/main/1/pre', 1],
			['/ch/5', '/main/1', 'POST', '/ch/5/main/1/pre', 0],
			['/bus/1', '/bus/3', 'PRE', '/bus/1/send/3/pre', 1],
			['/bus/2', '/main/2', 'POST', '/bus/2/main/2/pre', 0],
			['/main/1', '/mtx/2', 'PRE', '/main/1/send/MX2/pre', 1],
		])('sets %s → %s to %s', async (src, dest, tap, path, value) => {
			await h.run(CommonActions.SetSendTap, { src, dest, tap })
			expect(h.fake.sent).toEqual([{ path, value }])
			expect(h.fake.logger.warn).not.toHaveBeenCalled()
		})

		it.each([
			['/ch/5', '/main/1'],
			['/bus/1', '/mtx/2'],
			['/main/1', '/mtx/2'],
		])('warns and sends nothing for Group on %s → %s', async (src, dest) => {
			await h.run(CommonActions.SetSendTap, { src, dest, tap: 'GRP' })
			expect(h.fake.sent).toEqual([])
			expect(h.fake.logger.warn).toHaveBeenCalledTimes(1)
			expect(h.fake.logger.warn.mock.calls[0][0]).toContain('has no Group tap')
		})

		it('warns and sends nothing for a main to bus send', async () => {
			await h.run(CommonActions.SetSendTap, { src: '/main/1', dest: '/bus/2', tap: 'PRE' })
			expect(h.fake.sent).toEqual([])
			expect(h.fake.logger.warn).toHaveBeenCalledWith('Send Main 1 → Bus 2 skipped: no such send')
		})
	})

	describe('Set Send Mute', () => {
		it('inverts mute into the send on switch', async () => {
			await h.run(CommonActions.SetSendMute, { src: '/ch/1', dest: '/bus/1', mute: '1' })
			await h.run(CommonActions.SetSendMute, { src: '/ch/1', dest: '/bus/1', mute: '0' })
			expect(h.fake.sent).toEqual([
				{ path: '/ch/1/send/1/on', value: 0 },
				{ path: '/ch/1/send/1/on', value: 1 },
			])
		})

		it('passes toggle through unchanged', async () => {
			await h.run(CommonActions.SetSendMute, { src: '/bus/2', dest: '/main/1', mute: '-1' })
			expect(h.fake.sent).toEqual([{ path: '/bus/2/main/1/on', value: -1 }])
		})

		it('mutes a main to matrix send', async () => {
			await h.run(CommonActions.SetSendMute, { src: '/main/1', dest: '/mtx/2', mute: '1' })
			expect(h.fake.sent).toEqual([{ path: '/main/1/send/MX2/on', value: 0 }])
		})

		it('warns and sends nothing for a main to bus send', async () => {
			await h.run(CommonActions.SetSendMute, { src: '/main/1', dest: '/bus/2', mute: '1' })
			expect(h.fake.sent).toEqual([])
			expect(h.fake.logger.warn).toHaveBeenCalledTimes(1)
		})
	})

	describe('Several sources at once (#372)', () => {
		it('sets the level of each picked source to the destination', async () => {
			await h.run(CommonActions.SetSendFader, {
				src: ['/ch/1', '/aux/2', '/bus/3'],
				dest: '/bus/4',
				level: -10,
				...instant,
			})
			expect(h.fake.sent).toEqual([
				{ path: '/ch/1/send/4/lvl', value: -10 },
				{ path: '/aux/2/send/4/lvl', value: -10 },
				{ path: '/bus/3/send/4/lvl', value: -10 },
			])
		})

		it('takes the sources as comma-separated text, as an expression gives them', async () => {
			await h.run(CommonActions.SetSendPanorama, { src: '/ch/1, /ch/2', dest: '/mtx/1', pan: 0, ...instant })
			expect(h.fake.sent).toEqual([
				{ path: '/ch/1/send/MX1/pan', value: 0 },
				{ path: '/ch/2/send/MX1/pan', value: 0 },
			])
		})

		it('sets the rest and warns once for all the sources that cannot send', async () => {
			await h.run(CommonActions.SetSendFader, {
				src: ['/main/1', '/ch/1', '/main/2'],
				dest: '/bus/1',
				level: -10,
				...instant,
			})
			expect(h.fake.sent).toEqual([{ path: '/ch/1/send/1/lvl', value: -10 }])
			expect(h.fake.logger.warn).toHaveBeenCalledTimes(1)
			expect(h.fake.logger.warn).toHaveBeenCalledWith('Sends Main 1 → Bus 1, Main 2 → Bus 1 skipped: no such send')
		})

		it('names each reason for a skip in the one warning', async () => {
			await h.run(CommonActions.SetSendPanorama, {
				src: ['/ch/1', '/bus/2', '/main/1'],
				dest: '/bus/3',
				pan: 0,
				...instant,
			})
			expect(h.fake.sent).toEqual([{ path: '/ch/1/send/3/pan', value: 0 }])
			expect(h.fake.logger.warn).toHaveBeenCalledTimes(1)
			expect(h.fake.logger.warn).toHaveBeenCalledWith(
				'Send Bus 2 → Bus 3 skipped: it has no pan; Send Main 1 → Bus 3 skipped: no such send',
			)
		})

		it('skips a bus sending to itself without a warning', async () => {
			await h.run(CommonActions.SetSendMute, { src: ['/bus/1', '/bus/2'], dest: '/bus/1', mute: '0' })
			expect(h.fake.sent).toEqual([{ path: '/bus/2/send/1/on', value: 1 }])
			expect(h.fake.logger.warn).not.toHaveBeenCalled()
		})

		it('mutes each picked send, and toggles each on its own', async () => {
			await h.run(CommonActions.SetSendMute, { src: ['/ch/1', '/ch/2'], dest: '/mtx/1', mute: '1' })
			await h.run(CommonActions.SetSendMute, { src: ['/ch/1', '/ch/2'], dest: '/mtx/1', mute: '-1' })
			expect(h.fake.sent).toEqual([
				{ path: '/ch/1/send/MX1/on', value: 0 },
				{ path: '/ch/2/send/MX1/on', value: 0 },
				{ path: '/ch/1/send/MX1/on', value: -1 },
				{ path: '/ch/2/send/MX1/on', value: -1 },
			])
		})

		it('sets the tap of each picked send, as each send takes it', async () => {
			await h.run(CommonActions.SetSendTap, { src: ['/ch/1', '/bus/2', '/main/1'], dest: '/mtx/3', tap: 'PRE' })
			expect(h.fake.sent).toEqual([
				{ path: '/ch/1/send/MX3/mode', value: 'PRE' },
				{ path: '/bus/2/send/MX3/pre', value: 1 },
				{ path: '/main/1/send/MX3/pre', value: 1 },
			])
		})

		it('loads every picked send from the desk when subscribed', async () => {
			await h.subscribe(CommonActions.SetSendFader, { src: ['/ch/3', '/main/1', '/aux/1'], dest: '/mtx/2' })
			expect(h.fake.ensureLoaded.mock.calls.map(([path]) => path)).toEqual([
				'/ch/3/send/MX2/lvl',
				'/main/1/send/MX2/lvl',
				'/aux/1/send/MX2/lvl',
			])
			expect(h.fake.logger.warn).not.toHaveBeenCalled()
		})

		it('learns the panorama of the first picked send', async () => {
			h.fake.setDesk('/ch/4/send/1/pan', 30)
			h.fake.setDesk('/ch/5/send/1/pan', -30)
			expect(await h.learn(CommonActions.SetSendPanorama, { src: ['/ch/4', '/ch/5'], dest: '/bus/1' })).toEqual({
				pan: 30,
			})
		})
	})

	describe('Adjust, store and restore send level', () => {
		it('adjusts from -90 dB when the send is at -oo', async () => {
			h.fake.setDesk('/ch/1/main/1/lvl', -144)
			await h.run(CommonActions.DeltaSendFader, { src: '/ch/1', dest: '/main/1', delta: 6, ...instant })
			expect(h.fake.sent).toEqual([{ path: '/ch/1/main/1/lvl', value: -84 }])
		})

		it('undoes the last send adjustment', async () => {
			h.fake.setDesk('/ch/1/send/1/lvl', -10)
			await h.run(CommonActions.DeltaSendFader, { src: '/ch/1', dest: '/bus/1', delta: -5, ...instant })
			await h.run(CommonActions.UndoDeltaSendFader, { src: '/ch/1', dest: '/bus/1', ...instant })
			expect(h.fake.sent.map((s) => s.value)).toEqual([-15, -10])
		})

		it('restores a stored send level', async () => {
			h.fake.setDesk('/aux/1/send/MX2/lvl', -3)
			await h.run(CommonActions.StoreSendFader, { src: '/aux/1', dest: '/mtx/2' })
			h.fake.setDesk('/aux/1/send/MX2/lvl', -40)
			await h.run(CommonActions.RestoreSendFader, { src: '/aux/1', dest: '/mtx/2', ...instant })
			expect(h.fake.sent).toEqual([{ path: '/aux/1/send/MX2/lvl', value: -3 }])
		})

		it.each([CommonActions.DeltaSendFader, CommonActions.UndoDeltaSendFader, CommonActions.RestoreSendFader])(
			'%s skips a main to bus send',
			async (id) => {
				h.fake.setDesk('/main/1/send/1/lvl', -10)
				await h.run(id, { src: '/main/1', dest: '/bus/1', delta: 3, ...instant })
				expect(h.fake.sent).toEqual([])
				expect(h.fake.logger.warn).toHaveBeenCalledTimes(1)
				expect(h.fake.logger.warn).toHaveBeenCalledWith('Send Main 1 → Bus 1 skipped: no such send')
			},
		)
	})

	describe('Send panorama', () => {
		it.each([
			['/ch/1', '/main/1', 'Send Channel 1 → Main 1 skipped: it has no pan'],
			['/main/1', '/bus/1', 'Send Main 1 → Bus 1 skipped: no such send'],
		])('adjusting %s → %s warns and sends nothing', async (src, dest, warning) => {
			await h.run(CommonActions.DeltaSendPanorama, { src, dest, delta: 5, ...instant })
			expect(h.fake.sent).toEqual([])
			expect(h.fake.logger.warn).toHaveBeenCalledTimes(1)
			expect(h.fake.logger.warn).toHaveBeenCalledWith(warning)
		})

		it('sets the panorama of a channel to bus send', async () => {
			await h.run(CommonActions.SetSendPanorama, { src: '/ch/2', dest: '/bus/3', pan: -25, ...instant })
			expect(h.fake.sent).toEqual([{ path: '/ch/2/send/3/pan', value: -25 }])
		})

		it('adjusts and undoes the send panorama', async () => {
			h.fake.setDesk('/aux/1/send/2/pan', 10)
			await h.run(CommonActions.DeltaSendPanorama, { src: '/aux/1', dest: '/bus/2', delta: 20, ...instant })
			await h.run(CommonActions.UndoDeltaSendPanorama, { src: '/aux/1', dest: '/bus/2', ...instant })
			expect(h.fake.sent.map((s) => s.value)).toEqual([30, 10])
		})
	})
})
