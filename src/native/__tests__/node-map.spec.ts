import { expect, it } from 'vitest'
import { walkNodeMap } from '../node-map.js'
import { ROOT_ID, type NodeDefinition } from '../protocol.js'

const CH = 0x70b1f839
const CH_1 = -2021420337
const CH_2 = 0x11
const FDR_1 = 950957506
const FDR_2 = 0x12
const CTL = 0x20
const STAT = -1344253648
const SELIDX = -2018640324

const node = (parent: number, id: number, name: string, index = 0): NodeDefinition => ({
	parent,
	id,
	index,
	name,
	longname: '',
	type: 'node',
	readOnly: false,
})
const fader = (parent: number, id: number): NodeDefinition => ({
	...node(parent, id, 'fdr'),
	type: 'fdr',
	unit: 'dB',
})

const TREE = new Map<number, NodeDefinition[]>([
	[ROOT_ID, [node(ROOT_ID, CH, 'ch'), node(ROOT_ID, CTL, '$ctl')]],
	[CH, [node(CH, CH_1, '', 1), node(CH, CH_2, '', 2)]],
	[CH_1, [fader(CH_1, FDR_1)]],
	[CH_2, [fader(CH_2, FDR_2)]],
	[CTL, [node(CTL, STAT, '$stat')]],
	[STAT, [{ ...node(STAT, SELIDX, 'selidx'), type: 'int', min: 1, max: 76 }]],
])

function fakeConsole() {
	let inFlight = 0
	let mostInFlight = 0
	const requested: number[] = []
	const define = async (id: number): Promise<NodeDefinition[]> => {
		requested.push(id)
		inFlight++
		mostInFlight = Math.max(mostInFlight, inFlight)
		return new Promise((resolve) =>
			setImmediate(() => {
				inFlight--
				resolve(TREE.get(id) ?? [])
			}),
		)
	}
	return { define, requested, mostInFlight: () => mostInFlight }
}

it('walks the tree from the root and looks up paths and ids both ways', async () => {
	const map = await walkNodeMap(fakeConsole().define)

	expect(map.idOf('/ch/1/fdr')).toBe(FDR_1)
	expect(map.idOf('/$ctl/$stat/selidx')).toBe(SELIDX)
	expect(map.pathOf(FDR_2)).toBe('/ch/2/fdr')
	expect(map.pathOf(CH_1)).toBe('/ch/1')
	expect(map.definition('/$ctl/$stat/selidx')).toMatchObject({ type: 'int', min: 1, max: 76 })
	expect(map.idOf('/ch/3/fdr')).toBeUndefined()
	expect(map.pathOf(0x7fff)).toBeUndefined()
})

it('counts definitions and leaves', async () => {
	const map = await walkNodeMap(fakeConsole().define)

	expect(map.size).toBe(8)
	expect(map.leaves).toBe(3)
})

it('asks for the definitions of each node once, with several requests in flight', async () => {
	const fake = fakeConsole()
	await walkNodeMap(fake.define)

	expect(fake.requested).toHaveLength(6)
	expect(new Set(fake.requested)).toEqual(new Set([ROOT_ID, CH, CH_1, CH_2, CTL, STAT]))
	expect(fake.mostInFlight()).toBeGreaterThan(1)
})

const DYN = 0x30
const THR = 0x31
const KNEE = 0x32
const DET = 0x33
const leaf = (
	parent: number,
	id: number,
	name: string,
	index: number,
	type: NodeDefinition['type'],
): NodeDefinition => ({
	...node(parent, id, name, index),
	type,
})

it('re-reading a node replaces its children: slot paths follow the new model, the rest leave', async () => {
	const tree = new Map(TREE)
	tree.set(CH_1, [fader(CH_1, FDR_1), node(CH_1, DYN, 'dyn')])
	tree.set(DYN, [leaf(DYN, THR, 'thr', 1, 'linf'), leaf(DYN, KNEE, 'knee', 2, 'int'), leaf(DYN, DET, 'det', 3, 'enum')])
	const map = await walkNodeMap(async (id) => tree.get(id) ?? [])
	expect(map.leaves).toBe(6)

	const removed = map.replaceChildren(DYN, [leaf(DYN, THR, 'ingain', 1, 'linf'), leaf(DYN, KNEE, 'mode', 2, 'enum')])

	expect(removed).toEqual([DET])
	expect(map.idOf('/ch/1/dyn/thr')).toBeUndefined()
	expect(map.idOf('/ch/1/dyn/det')).toBeUndefined()
	expect(map.idOf('/ch/1/dyn/ingain')).toBe(THR)
	expect(map.pathOf(KNEE)).toBe('/ch/1/dyn/mode')
	expect(map.definitionOf(KNEE)).toMatchObject({ type: 'enum' })
	expect(map.pathOf(DET)).toBeUndefined()
	expect(map.leaves).toBe(5)
	expect(map.size).toBe(11)
})

it('re-reading a node with fewer node children drops their subtrees', async () => {
	const map = await walkNodeMap(fakeConsole().define)

	expect(map.replaceChildren(CH, [node(CH, CH_1, '', 1)])).toEqual([CH_2, FDR_2])

	expect(map.idOf('/ch/1/fdr')).toBe(FDR_1)
	expect(map.idOf('/ch/2/fdr')).toBeUndefined()
	expect(map.leaves).toBe(2)
})
