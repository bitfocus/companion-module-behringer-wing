import { describe, expect, it } from 'vitest'
import { resolveSend } from '../send.js'

describe('resolveSend', () => {
	it.each([
		['/ch/1', '/bus/2', 'lvl', { path: '/ch/1/send/2/lvl' }],
		['/ch/1', '/mtx/3', 'pan', { path: '/ch/1/send/MX3/pan' }],
		['/aux/4', '/main/2', 'on', { path: '/aux/4/main/2/on' }],
		['/bus/5', '/main/4', 'lvl', { path: '/bus/5/main/4/lvl' }],
		['/main/1', '/mtx/8', 'lvl', { path: '/main/1/send/MX8/lvl' }],
		['/main/2', '/bus/5', 'lvl', { warning: 'Send Main 2 → Bus 5 skipped: no such send' }],
		['/main/2', '/main/1', 'on', { warning: 'Send Main 2 → Main 1 skipped: no such send' }],
		['/ch/1', '/ch/2', 'lvl', { warning: 'Send Channel 1 → Channel 2 skipped: no such send' }],
		['/ch/1', 'bogus', 'lvl', { warning: 'Send Channel 1 → bogus skipped: no such send' }],
		['/bus/2', '/bus/3', 'pan', { warning: 'Send Bus 2 → Bus 3 skipped: it has no pan' }],
		['/main/1', '/mtx/1', 'pan', { warning: 'Send Main 1 → Matrix 1 skipped: it has no pan' }],
		['/ch/1', '/bus/2', { tap: 'GRP' }, { path: '/ch/1/send/2/mode', value: 'GRP' }],
		['/aux/3', '/mtx/4', { tap: 'POST' }, { path: '/aux/3/send/MX4/mode', value: 'POST' }],
		['/ch/5', '/main/1', { tap: 'PRE' }, { path: '/ch/5/main/1/pre', value: 1 }],
		['/main/1', '/mtx/2', { tap: 'POST' }, { path: '/main/1/send/MX2/pre', value: 0 }],
		[
			'/main/1',
			'/mtx/2',
			{ tap: 'GRP' },
			{ warning: 'Send Main 1 → Matrix 2 skipped: it has no Group tap, only Pre or Post' },
		],
		['/ch/1', '/bus/2', { tap: 'X' }, { warning: 'Send Channel 1 → Bus 2 skipped: it has no X tap' }],
		['/main/1', '/bus/2', { tap: 'PRE' }, { warning: 'Send Main 1 → Bus 2 skipped: no such send' }],
	] as const)('%s → %s, %o', (src, dest, part, expected) => {
		expect(resolveSend(src, dest, part)).toEqual(expected)
	})
})
