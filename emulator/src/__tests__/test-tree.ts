import { treeFromRecord, type Tree } from '../tree.ts'

/** A small hand-written tree for tests that need exact control over the definitions. */
export const testTree: Tree = treeFromRecord({
	'/ch/1/fdr': { type: 'float', min: -144, max: 10, unit: 'dB' },
	'/ch/1/$fdr': { type: 'float', min: -144, max: 10, unit: 'dB' },
	'/ch/1/pan': { type: 'float', min: -100, max: 100 },
	'/ch/1/mute': { type: 'int', min: 0, max: 1 },
	'/ch/1/name': { type: 'string' },
	'/ch/1/eq/mdl': { type: 'enum', items: ['STD', 'SOUL', 'E88', 'E84', 'F110', 'PULSAR', 'MACH4'] },
})
