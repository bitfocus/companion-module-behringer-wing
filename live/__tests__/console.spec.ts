import { describe, expect, it } from 'vitest'
import { checkConsole, parseIdentity } from '../src/console.ts'

describe('parseIdentity', () => {
	it('reads a WING Compact reply', () => {
		expect(parseIdentity('WING,192.168.1.10,PGM-WING,wing-compact,S1234,3.1.1')).toEqual({
			address: '192.168.1.10',
			name: 'PGM-WING',
			model: 'compact',
			modelName: 'wing-compact',
			serial: 'S1234',
			firmware: '3.1.1',
		})
	})

	it('maps the full console and the Rack', () => {
		expect(parseIdentity('WING,10.0.0.2,A,ngc-full,S,3.0.5')?.model).toBe('full')
		expect(parseIdentity('WING,10.0.0.2,A,wing-rack,S,3.0.5')?.model).toBe('rack')
	})

	it('rejects a reply that is not from a WING', () => {
		expect(parseIdentity('X32,10.0.0.2,A,B,C,4.0')).toBeUndefined()
	})
})

describe('checkConsole', () => {
	const compact = parseIdentity('WING,192.168.1.10,PGM,wing-compact,S,3.1.1')!

	it('accepts a console of the expected model', () => {
		expect(checkConsole(compact, 'compact')).toEqual({ ok: true, warnings: [] })
	})

	it('refuses a model mismatch', () => {
		const result = checkConsole(compact, 'full')
		expect(result.ok).toBe(false)
		expect(result.ok ? '' : result.reason).toMatch(/compact.*full|full.*compact/i)
	})

	it('refuses a model it does not know', () => {
		const odd = parseIdentity('WING,1.2.3.4,A,wing-mini,S,3.1.1')!
		expect(checkConsole(odd).ok).toBe(false)
	})

	it('warns on firmware older than the schema', () => {
		const old = parseIdentity('WING,1.2.3.4,A,wing-compact,S,2.1')!
		expect(checkConsole(old, undefined, '3.0.5')).toEqual({
			ok: true,
			warnings: [expect.stringMatching(/2\.1.*3\.0\.5/)],
		})
	})
})
