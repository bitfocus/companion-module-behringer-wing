import { describe, expect, it } from 'vitest'
import {
	capturePlan,
	diffCaptures,
	openCapturer,
	parseNodeData,
	schemaLeaves,
	type Capture,
	type CaptureSource,
} from '../src/capture.ts'
import type { Reading } from '../src/osc-client.ts'
import { DEFAULT_SANDBOX } from '../src/sandbox.ts'

const reading = (path: string, ascii: string): Reading => ({ path, ascii, args: [{ type: 's', value: ascii }] })
const capture = (values: Record<string, string>): Capture =>
	new Map(Object.entries(values).map(([path, ascii]) => [path, reading(path, ascii)]))

describe('diffCaptures', () => {
	it('lists a leaf that changed, appeared or went away', () => {
		const before = capture({ '/ch/40/fdr': '0.0', '/ch/40/pan': '0', '/ch/40/eq/1g': '0.0' })
		const after = capture({ '/ch/40/fdr': '0.0', '/ch/40/pan': '20', '/ch/40/eq/1q': '2.0' })
		expect(diffCaptures(before, after)).toEqual([
			{ path: '/ch/40/pan', before: '0', after: '20' },
			{ path: '/ch/40/eq/1g', before: '0.0' },
			{ path: '/ch/40/eq/1q', after: '2.0' },
		])
	})

	it('leaves out what the case may change', () => {
		const before = capture({ '/ch/40/in/set/$g': '0.0', '/ch/40/fdr': '0.0' })
		const after = capture({ '/ch/40/in/set/$g': '6.0', '/ch/40/fdr': '-3.0' })
		expect(diffCaptures(before, after, (path) => path === '/ch/40/in/set/$g')).toEqual([
			{ path: '/ch/40/fdr', before: '0.0', after: '-3.0' },
		])
	})

	it('leaves out ignored leaves', () => {
		const before = capture({ '/cards/wlive/1/$stat/etime': '10', '/play/$pos': '1.0' })
		const after = capture({ '/cards/wlive/1/$stat/etime': '20', '/play/$pos': '2.0' })
		expect(diffCaptures(before, after)).toEqual([])
	})
})

describe('parseNodeData', () => {
	it('reads entries in child nodes from the steps they name', () => {
		expect(parseNodeData('/ch/2/in', 'set.inv=0,trim=1.5,.conn.grp=OFF,')).toEqual(
			new Map([
				['/ch/2/in/set/inv', '0'],
				['/ch/2/in/set/trim', '1.5'],
				['/ch/2/in/conn/grp', 'OFF'],
			]),
		)
	})

	it('keeps a comma inside a value', () => {
		expect(parseNodeData('/ch/2', 'name=Vox, lead,mute=0,')).toEqual(
			new Map([
				['/ch/2/name', 'Vox, lead'],
				['/ch/2/mute', '0'],
			]),
		)
	})

	it('refuses text that is not node data', () => {
		expect(parseNodeData('/ch/2', 'in,flt,eq')).toBeUndefined()
	})
})

describe('the Sandbox capture', () => {
	it('covers every Sandbox node, the global leaves and declared paths outside any strip', () => {
		const plan = capturePlan(DEFAULT_SANDBOX, ['/ch/40/fdr', '/ch/1/$solo', '/play/repeat'])
		expect(plan.nodes).toEqual(expect.arrayContaining(['/ch/40', '/dca/16', '/cfg/mon/1', '/$ctl/gpio/1', '/cfg/solo']))
		expect(plan.leaves).toEqual(['/io/altsw', '/$ctl/$stat/sof', '/$ctl/$stat/selidx', '/play/repeat'])
	})

	it('reads node data where it answers and the schema leaves where it does not', async () => {
		const values = new Map<string, string>([
			['/ch/40/fdr', '0.0'],
			['/ch/40/$solo', '0'],
			['/cfg/mon/1/pan', '-10.0'],
		])
		const source: CaptureSource = {
			nodeData: async (path) => (path === '/ch/40' ? `fdr=${values.get('/ch/40/fdr')},` : undefined),
			getMany: async (paths) => new Map(paths.filter((p) => values.has(p)).map((p) => [p, reading(p, values.get(p)!)])),
		}
		const capturer = openCapturer(source, { nodes: ['/ch/40', '/cfg/mon/1'], leaves: [] })
		const first = await capturer.capture()
		expect(capturer.methods).toEqual(
			new Map([
				['/ch/40', 'node data'],
				['/cfg/mon/1', 'leaf by leaf'],
			]),
		)
		expect([...first.keys()].sort()).toEqual(['/cfg/mon/1/pan', '/ch/40/$solo', '/ch/40/fdr'])
		expect(schemaLeaves('/cfg/mon/1')).toContain('/cfg/mon/1/pan')

		values.set('/ch/40/fdr', '-5.0')
		values.set('/ch/40/$solo', '1')
		expect(diffCaptures(first, await capturer.capture())).toEqual([
			{ path: '/ch/40/fdr', before: '0.0', after: '-5.0' },
			{ path: '/ch/40/$solo', before: '0', after: '1' },
		])
	})
})
