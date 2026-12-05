import { describe, expect, it } from 'vitest'
import { covers, derivedIntent, moduleSideEffects, setsOf, type Intent } from '../src/intent.ts'
import { DEFAULT_SANDBOX } from '../src/sandbox.ts'

const context = { sandbox: DEFAULT_SANDBOX, strips: ['/ch/1', '/ch/40', '/dca/16'] }

const intentOf = (actionId: string, options: Record<string, unknown>): Intent => {
	const declared = derivedIntent(actionId)!(options as never, context)
	return Array.isArray(declared) ? { sets: declared, follows: [] } : declared
}

describe('the declared intent', () => {
	it('takes the path from the module tables', () => {
		expect(intentOf('set-gain', { sel: '/ch/40', gain: 6 }).sets).toEqual(['/ch/40/in/set/$g'])
		expect(intentOf('set-send-fader', { src: '/ch/40', dest: '/mtx/8' }).sets).toEqual(['/ch/40/send/MX8/lvl'])
		expect(intentOf('set-delay-amount', { sel: '/bus/16' }).sets).toEqual(['/bus/16/dly/mode', '/bus/16/dly/dly'])
	})

	it('lets a model change move the parameters below it', () => {
		const intent = intentOf('set-channel-eq-type', { channel: '/ch/40', model: 'SOUL' })
		expect(covers(intent, '/ch/40/eq/mdl')).toBe(true)
		expect(covers(intent, '/ch/40/eq/1g')).toBe(true)
		expect(covers(intent, '/ch/40/fdr')).toBe(false)
	})
})

describe('the module side of the side effect check', () => {
	const gain = intentOf('set-gain', { sel: '/ch/40' })

	it('fails an action that sends an extra fader Set', () => {
		const sent = [
			{ address: '/ch/40/in/set/$g' },
			{ address: '/ch/40/in/set/$g', argument: 6 },
			{ address: '/ch/40/fdr', argument: 0 },
		]
		expect(moduleSideEffects(setsOf(sent), gain)).toEqual([{ path: '/ch/40/fdr', value: '0' }])
	})

	it('passes the declared Set and ignores Gets, node queries and Subscription renewals', () => {
		const sent = [
			{ address: '/ch/40/fdr' },
			{ address: '/$ctl/lib', argument: '?' },
			{ address: '/*S', argument: 0 },
			{ address: '/ch/40/in/set/$g', argument: 6 },
		]
		expect(moduleSideEffects(setsOf(sent), gain)).toEqual([])
	})
})
