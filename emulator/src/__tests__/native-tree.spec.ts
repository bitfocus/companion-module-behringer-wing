import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { encodeNodeRead, encodeNodeSet } from '../../../src/native/protocol.ts'
import { hex } from '../../../src/native/node-definition.ts'
import { startEmulator, type Emulator } from '../index.ts'
import { ENGINE_CHANNEL } from '../native-engine.ts'
import {
	connectNativeClient,
	definitions,
	parseEngine,
	request,
	type DefinitionRecord,
	type NativeClient,
} from './client.ts'

// Expected ids are those a WING Compact on FW 3.1.1 sent, from the probes the spec cites as [FC] and [TC].

let emulator: Emulator
let client: NativeClient

beforeEach(async () => {
	emulator = await startEmulator()
	client = await connectNativeClient(emulator.nativePort)
})

afterEach(async () => {
	client.close()
	await emulator.stop()
})

const hashBytes = (id: number): number[] => [(id >>> 24) & 0xff, (id >>> 16) & 0xff, (id >>> 8) & 0xff, id & 0xff]
const idsByName = (records: DefinitionRecord[]): Record<string, string> =>
	Object.fromEntries(records.map((record) => [record.name, hex(record.id)]))
const idsByIndex = (records: DefinitionRecord[]): Record<number, string> =>
	Object.fromEntries(records.filter((record) => record.index > 0).map((record) => [record.index, hex(record.id)]))

async function define(id: number): Promise<DefinitionRecord[]> {
	return definitions(await request(client, 0xd7, ...hashBytes(id), 0xdd))
}

const CH40_EQ = 0x504d6d75
const CH40_DYN = 0xb833200f
const AUX1_DYN = 0xc2d965ed
const CH1_DYN = 0xd07f01ed
// FW 3.0.5 had no aux dynamics model, so only the native tree has this one.
const AUX1_DYN_MDL = 0x45bbb1c9

describe('the captured FW 3.1.1 tree', () => {
	test('a dd on /ch/40/eq gives the console ids of its children and the STD slots', async () => {
		const records = await define(CH40_EQ)

		expect(idsByName(records)).toEqual({
			on: '3d84f32a',
			mdl: '5bbf3a50',
			mix: 'b81d18ba',
			$solo: 'ceb5c1f5',
			$solobd: 'd589935e',
			lg: 'e17fc360',
			lf: '14238c73',
			lq: '548949ce',
			leq: '7731d43f',
			'1g': '4437b98a',
			'1f': 'de419400',
			'1q': '2124bd13',
			'2g': 'b3ca7a79',
			'2f': '10d304df',
			'2q': 'd4374796',
			'3g': 'ef1b24e3',
			'3f': '21c0ce49',
			'3q': '4ec933fa',
			'4g': '442f3db8',
			'4f': '51d27b06',
			'4q': '6bdc559c',
			hg: '3ac1fee9',
			hf: '80ca649a',
			hq: '9e706e45',
			heq: '89d38f7f',
		})
		expect(new Set(records.map((record) => record.parent))).toEqual(new Set([CH40_EQ]))
	})

	test('/aux/1/dyn/thr under CMB has the console id', async () => {
		const set = emulator.waitFor({ address: 'native:set' }, { newOnly: true })
		client.write(encodeNodeSet(AUX1_DYN_MDL | 0, { type: 's', value: 'CMB' })!)
		expect((await set).problem).toBeUndefined()

		expect(idsByName(await define(AUX1_DYN)).thr).toBe('b1800353')
	})

	test('the slots of /ch/40/dyn keep their ids from COMP to LA, with the names and types of the model', async () => {
		emulator.edit('/ch/40/dyn/mdl', 'COMP')
		const comp = await define(CH40_DYN)
		emulator.edit('/ch/40/dyn/mdl', 'LA')
		const la = await define(CH40_DYN)

		const firstThree = (records: DefinitionRecord[]): [string, string, number][] =>
			records.filter((record) => record.index >= 1 && record.index <= 3).map((r) => [r.name, hex(r.id), r.flags >> 4])
		expect(firstThree(comp)).toEqual([
			['thr', '54279431', 1],
			['ratio', '1d4d3d84', 6],
			['knee', '03efccaa', 4],
		])
		expect(firstThree(la)).toEqual([
			['ingain', '54279431', 1],
			['peak', '1d4d3d84', 1],
			['mode', '03efccaa', 5],
		])
	})

	test('a block outside the sampled ones keeps each slot id across models, slots the capture never saw included', async () => {
		emulator.edit('/ch/1/dyn/mdl', 'ECL33')
		const wide = idsByIndex(await define(CH1_DYN))
		emulator.edit('/ch/1/dyn/mdl', 'COMP')
		const comp = idsByIndex(await define(CH1_DYN))
		emulator.edit('/ch/1/dyn/mdl', 'ECL33')

		expect(idsByIndex(await define(CH1_DYN))).toEqual(wide)
		expect(Object.keys(wide).length).toBeGreaterThan(Object.keys(comp).length)
		expect(comp[1]).toBe('104b1346')
		expect(wide[1]).toBe('104b1346')
		expect(new Set(Object.values(wide)).size).toBe(Object.keys(wide).length)
	})

	test('a model slot starts at its minimum, not at a show value', async () => {
		emulator.edit('/ch/40/dyn/mdl', 'COMP')
		const thr = 0x54279431

		client.write(encodeNodeRead(thr | 0))

		await expect
			.poll(() => parseEngine(client.received(ENGINE_CHANNEL)).filter((item) => 'id' in item && item.id === thr))
			.toEqual([{ kind: 'event', id: thr, value: -60 }])
	})
})
