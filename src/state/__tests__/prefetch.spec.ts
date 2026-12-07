import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createFakeInstance, type FakeInstance } from '../../__tests__/mock/instance.js'
import type WingInstance from '../../index.js'
import { getAllVariables, type VariableGroup } from '../../variables/index.js'

describe('variable prefetch on startup', () => {
	let fake: FakeInstance

	async function prefetch(skipped?: VariableGroup[]): Promise<string[]> {
		fake.self.config.skippedVariableGroups = skipped
		await fake.state.requestAllVariables(fake.self as unknown as WingInstance)
		await vi.runAllTimersAsync()
		return fake.sent.map((s) => s.path)
	}

	beforeEach(() => {
		vi.useFakeTimers()
		fake = createFakeInstance()
	})

	afterEach(() => {
		vi.useRealTimers()
	})

	it('requests every group when no skip list is configured', async () => {
		const paths = await prefetch()
		expect(paths).toEqual(
			expect.arrayContaining([
				'/ch/1/fdr',
				'/ch/1/send/1/lvl',
				'/play/$actstate',
				'/cards/wlive/$actlink',
				'/$ctl/$stat/sof',
			]),
		)
	})

	it('requests nothing for skipped groups', async () => {
		const paths = await prefetch(['channel-sends', 'usb', 'wlive', 'show-control'])
		expect(paths).toContain('/ch/1/fdr')
		expect(paths).not.toContain('/ch/1/send/1/lvl')
		expect(paths).not.toContain('/play/$actstate')
		expect(paths).not.toContain('/cards/wlive/$actlink')
		expect(paths).not.toContain('/$ctl/$stat/sof')
		expect(paths).not.toContain('/$ctl/lib/$actidx')
	})

	it('keeps requesting desk status and the scene list, which the module needs besides the variables', async () => {
		const paths = await prefetch(['show-control'])
		expect(paths).toContain('/io/altsw')
		expect(paths).toContain('/$ctl/lib')
	})

	it('leaves no rejected request unhandled once the connection is closed', async () => {
		const unhandled: unknown[] = []
		const collect = (reason: unknown) => unhandled.push(reason)
		process.on('unhandledRejection', collect)
		try {
			// A spy handles the rejections it records, so the connection gets a plain function
			const self = { ...fake.self, connection: { sendCommand: async () => Promise.reject(new Error('Not running')) } }
			fake.state.requestNames(self as unknown as WingInstance)
			await fake.state.requestAllVariables(self as unknown as WingInstance)
			await vi.runAllTimersAsync()
			vi.useRealTimers()
			await new Promise<void>((resolve) => setTimeout(resolve, 10))
			expect(unhandled).toEqual([])
		} finally {
			process.off('unhandledRejection', collect)
		}
	})

	it('requests every path the loaded variables are read from, once each', async () => {
		const paths = await prefetch(['channel-sends', 'aux-sends', 'bus-sends', 'main-sends'])
		const defined = getAllVariables(fake.self.model, ['usb', 'wlive', 'show-control', 'talkback', 'gpio']).flatMap(
			(v) => (v.path === undefined ? [] : [v.path].flat()),
		)

		expect(new Set(paths)).toEqual(new Set([...defined, '/$ctl/lib']))
		expect(paths).toHaveLength(new Set(paths).size)
	})

	it('requests the groups not skipped', async () => {
		const paths = await prefetch(['channel-sends'])
		expect(paths).toContain('/play/$actstate')
		expect(paths).toContain('/bus/1/send/2/lvl')
		expect(paths).not.toContain('/ch/1/send/1/lvl')
	})
})
