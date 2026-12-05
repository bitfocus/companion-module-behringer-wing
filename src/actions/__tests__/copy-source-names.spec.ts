import { describe, expect, it } from 'vitest'
import { setupActions } from './helpers.js'

const COPY = 'copy-source-names'
const namesOnly = { name: true, colour: false, icon: false, tags: false }

describe('Copy Source Names', () => {
	it('sets the names of the source range on the destination range', async () => {
		const { fake, run } = setupActions()
		fake.setDesk('/io/in/A/1/name', 'Kick')
		fake.setDesk('/io/in/A/2/name', 'Snare')

		await run(COPY, { from: 'A', fromStart: 1, to: ['USB'], toStart: 1, count: 2, ...namesOnly })

		expect(fake.sent).toEqual([
			{ path: '/io/in/USB/1/name', value: 'Kick' },
			{ path: '/io/in/USB/2/name', value: 'Snare' },
		])
	})

	it('copies colour, icon and tags along with the name when they are ticked', async () => {
		const { fake, run } = setupActions()
		fake.setDesk('/io/in/A/1/name', 'Kick')
		fake.setDesk('/io/in/A/1/col', 3)
		fake.setDesk('/io/in/A/1/icon', 12)
		fake.setDesk('/io/in/A/1/tags', '#drums')

		await run(COPY, {
			from: 'A',
			fromStart: 1,
			to: ['CRD'],
			toStart: 5,
			count: 1,
			name: true,
			colour: true,
			icon: true,
			tags: true,
		})

		expect(fake.sent).toEqual([
			{ path: '/io/in/CRD/5/name', value: 'Kick' },
			{ path: '/io/in/CRD/5/col', value: 3 },
			{ path: '/io/in/CRD/5/icon', value: 12 },
			{ path: '/io/in/CRD/5/tags', value: '#drums' },
		])
	})

	it('copies only the ticked values', async () => {
		const { fake, run } = setupActions()
		fake.setDesk('/io/in/A/1/name', 'Kick')
		fake.setDesk('/io/in/A/1/col', 3)

		await run(COPY, {
			from: 'A',
			fromStart: 1,
			to: ['USB'],
			toStart: 1,
			count: 1,
			name: false,
			colour: true,
			icon: false,
			tags: false,
		})

		expect(fake.sent).toEqual([{ path: '/io/in/USB/1/col', value: 3 }])
	})

	it('reads each source value from the console before setting', async () => {
		const { fake, run } = setupActions()
		fake.getAndWait.mockImplementation(async (path) => {
			fake.setDesk(path, path === '/io/in/A/1/name' ? 'Kick' : 'Snare')
			return true
		})

		await run(COPY, { from: 'A', fromStart: 1, to: ['USB'], toStart: 1, count: 2, ...namesOnly })

		expect(fake.getAndWait.mock.calls.map(([path]) => path)).toEqual(['/io/in/A/1/name', '/io/in/A/2/name'])
		expect(fake.sent.map((c) => c.value)).toEqual(['Kick', 'Snare'])
	})

	it('sets nothing and warns when a source value does not arrive', async () => {
		const { fake, run } = setupActions()
		fake.setDesk('/io/in/A/1/name', 'Kick')
		fake.setDesk('/io/in/A/2/name', 'Snare')
		fake.getAndWait.mockImplementation(async (path) => path !== '/io/in/A/2/name')

		await run(COPY, { from: 'A', fromStart: 1, to: ['USB'], toStart: 1, count: 2, ...namesOnly })

		expect(fake.sent).toEqual([])
		expect(fake.logger.warn).toHaveBeenCalledWith(expect.stringContaining('/io/in/A/2/name'))
	})

	it('sets nothing when the console answers without the value', async () => {
		const { fake, run } = setupActions()
		fake.setDesk('/io/in/A/1/name', 'Kick')

		await run(COPY, { from: 'A', fromStart: 1, to: ['USB'], toStart: 1, count: 2, ...namesOnly })

		expect(fake.sent).toEqual([])
		expect(fake.logger.warn).toHaveBeenCalledWith(expect.stringContaining('/io/in/A/2/name'))
	})

	it('skips destination values already known to match', async () => {
		const { fake, run } = setupActions()
		fake.setDesk('/io/in/A/1/name', 'Kick')
		fake.setDesk('/io/in/A/2/name', 'Snare')
		fake.setDesk('/io/in/A/1/col', 3)
		fake.setDesk('/io/in/A/2/col', 4)
		fake.setDesk('/io/in/USB/1/name', 'Kick')
		fake.setDesk('/io/in/USB/1/col', 3)
		fake.setDesk('/io/in/USB/2/name', 'Old')

		await run(COPY, { from: 'A', fromStart: 1, to: ['USB'], toStart: 1, count: 2, ...namesOnly, colour: true })

		expect(fake.sent).toEqual([
			{ path: '/io/in/USB/2/name', value: 'Snare' },
			{ path: '/io/in/USB/2/col', value: 4 },
		])
	})

	describe('prefix and postfix', () => {
		it('wrap each copied name', async () => {
			const { fake, run } = setupActions()
			fake.setDesk('/io/in/A/1/name', 'Kick')
			fake.setDesk('/io/in/A/1/tags', '#drums')

			await run(COPY, {
				from: 'A',
				fromStart: 1,
				to: ['USB'],
				toStart: 1,
				count: 1,
				...namesOnly,
				tags: true,
				prefix: 'REC ',
				postfix: ' L',
			})

			expect(fake.sent).toEqual([
				{ path: '/io/in/USB/1/name', value: 'REC Kick L' },
				{ path: '/io/in/USB/1/tags', value: '#drums' },
			])
			expect(fake.state.get('/io/in/USB/1/name')?.[0]).toEqual({ type: 's', value: 'REC Kick L' })
		})

		it('cut the name to the 16 characters a source name holds', async () => {
			const { fake, run } = setupActions()
			fake.setDesk('/io/in/A/1/name', 'Lead Vocal Left')

			await run(COPY, { from: 'A', fromStart: 1, to: ['USB'], toStart: 1, count: 1, ...namesOnly, prefix: 'USB ' })

			expect(fake.sent).toEqual([{ path: '/io/in/USB/1/name', value: 'USB Lead Vocal L' }])
		})

		it('skip a destination that already has the wrapped name', async () => {
			const { fake, run } = setupActions()
			fake.setDesk('/io/in/A/1/name', 'Kick')
			fake.setDesk('/io/in/USB/1/name', 'Kick REC')

			await run(COPY, { from: 'A', fromStart: 1, to: ['USB'], toStart: 1, count: 1, ...namesOnly, postfix: ' REC' })

			expect(fake.sent).toEqual([])
		})
	})

	describe('range', () => {
		const seedNames = (fake: ReturnType<typeof setupActions>['fake'], group: string, size: number) => {
			for (let n = 1; n <= size; n++) fake.setDesk(`/io/in/${group}/${n}/name`, `${group} ${n}`)
		}

		it('with count 0 copies as many as fit in the source and in each destination', async () => {
			const { fake, run } = setupActions()
			seedNames(fake, 'A', 48)

			await run(COPY, { from: 'A', fromStart: 45, to: ['USB', 'AES'], toStart: 1, count: 0, ...namesOnly })

			expect(fake.sent).toEqual([
				{ path: '/io/in/USB/1/name', value: 'A 45' },
				{ path: '/io/in/USB/2/name', value: 'A 46' },
				{ path: '/io/in/USB/3/name', value: 'A 47' },
				{ path: '/io/in/USB/4/name', value: 'A 48' },
				{ path: '/io/in/AES/1/name', value: 'A 45' },
				{ path: '/io/in/AES/2/name', value: 'A 46' },
			])
		})

		it('clamps a count that runs past the end of a destination', async () => {
			const { fake, run } = setupActions()
			seedNames(fake, 'A', 48)

			await run(COPY, { from: 'A', fromStart: 1, to: ['USB'], toStart: 47, count: 5, ...namesOnly })

			expect(fake.sent).toEqual([
				{ path: '/io/in/USB/47/name', value: 'A 1' },
				{ path: '/io/in/USB/48/name', value: 'A 2' },
			])
			expect(fake.getAndWait).toHaveBeenCalledTimes(2)
		})

		it('copies all 48 AES50 A names to USB and Card', async () => {
			const { fake, run } = setupActions()
			seedNames(fake, 'A', 48)

			await run(COPY, { from: 'A', fromStart: 1, to: ['USB', 'CRD'], toStart: 1, count: 0, ...namesOnly })

			expect(fake.sent).toHaveLength(96)
			expect(fake.sent.at(47)).toEqual({ path: '/io/in/USB/48/name', value: 'A 48' })
			expect(fake.sent.at(-1)).toEqual({ path: '/io/in/CRD/48/name', value: 'A 48' })
		})

		it('sizes the local inputs by the console model', async () => {
			const { fake, run } = setupActions()
			seedNames(fake, 'LCL', 8)

			await run(COPY, { from: 'LCL', fromStart: 1, to: ['USB'], toStart: 1, count: 0, ...namesOnly })

			expect(fake.sent).toHaveLength(8)
		})

		it('sets nothing for a start past the end of the group', async () => {
			const { fake, run } = setupActions()
			seedNames(fake, 'AES', 2)

			await run(COPY, { from: 'AES', fromStart: 3, to: ['USB'], toStart: 1, count: 0, ...namesOnly })

			expect(fake.sent).toEqual([])
			expect(fake.getAndWait).not.toHaveBeenCalled()
		})
	})

	it('records the set values in the module state', async () => {
		const { fake, run } = setupActions()
		fake.setDesk('/io/in/A/1/name', 'Kick')
		fake.setDesk('/io/in/A/1/col', 3)

		await run(COPY, { from: 'A', fromStart: 1, to: ['USB'], toStart: 1, count: 1, ...namesOnly, colour: true })

		expect(fake.state.get('/io/in/USB/1/name')?.[0]).toEqual({ type: 's', value: 'Kick' })
		expect(fake.state.get('/io/in/USB/1/col')?.[0]).toEqual({ type: 'i', value: 3 })
	})

	it('takes the destinations as comma-separated text from an expression, leaving out unknown groups', async () => {
		const { fake, run } = setupActions()
		fake.setDesk('/io/in/A/1/name', 'Kick')

		await run(COPY, { from: 'A', fromStart: 1, to: 'USB, CRD,CH', toStart: 1, count: 1, ...namesOnly })

		expect(fake.sent.map((c) => c.path)).toEqual(['/io/in/USB/1/name', '/io/in/CRD/1/name'])
		expect(fake.logger.warn).toHaveBeenCalledWith(expect.stringContaining("'CH'"))
	})
})
