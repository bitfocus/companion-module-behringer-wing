import { describe, expect, it } from 'vitest'
import { parseSendSources, resolveSends } from '../send.js'

describe('parseSendSources', () => {
	it.each([
		[
			['/ch/1', '/aux/2'],
			['/ch/1', '/aux/2'],
		],
		['/ch/1, /ch/2,,/ch/1', ['/ch/1', '/ch/2']],
		['', []],
		[undefined, []],
	])('%o → %o', (raw, expected) => {
		expect(parseSendSources(raw)).toEqual(expected)
	})
})

describe('resolveSends', () => {
	it('resolves every source and warns about none when all can send', () => {
		expect(resolveSends(['/ch/1', '/aux/2'], '/bus/3', 'lvl')).toEqual({
			sends: [{ path: '/ch/1/send/3/lvl' }, { path: '/aux/2/send/3/lvl' }],
		})
	})

	it('skips a source that is the destination without a warning', () => {
		expect(resolveSends(['/bus/1', '/bus/2'], '/bus/1', 'on')).toEqual({ sends: [{ path: '/bus/2/send/1/on' }] })
	})

	it('groups the skipped sends by reason in one warning', () => {
		expect(resolveSends(['/main/1', '/ch/1', '/bus/2', '/main/2'], '/bus/1', 'pan')).toEqual({
			sends: [{ path: '/ch/1/send/1/pan' }],
			warning: 'Sends Main 1 → Bus 1, Main 2 → Bus 1 skipped: no such send; Send Bus 2 → Bus 1 skipped: it has no pan',
		})
	})

	it('resolves taps with their values', () => {
		expect(resolveSends(['/ch/1', '/main/1'], '/mtx/2', { tap: 'PRE' })).toEqual({
			sends: [
				{ path: '/ch/1/send/MX2/mode', value: 'PRE' },
				{ path: '/main/1/send/MX2/pre', value: 1 },
			],
		})
	})
})
