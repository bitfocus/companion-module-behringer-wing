import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createFakeInstance, type FakeInstance } from '../../__tests__/mock/instance.js'
import type WingInstance from '../../index.js'
import type { VariableGroup } from '../../variables/index.js'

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

	it('requests the groups not skipped', async () => {
		const paths = await prefetch(['channel-sends'])
		expect(paths).toContain('/play/$actstate')
		expect(paths).toContain('/bus/1/send/2/lvl')
		expect(paths).not.toContain('/ch/1/send/1/lvl')
	})
})
