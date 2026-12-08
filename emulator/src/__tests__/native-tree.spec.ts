import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { encodeNodeRead, encodeNodeSet } from '../../../src/native/protocol.ts'
import type { NativeValue } from '../../../src/native/convert.ts'
import { hex } from '../../../src/native/node-definition.ts'
import { startEmulator, type Emulator } from '../index.ts'
import { ENGINE_CHANNEL } from '../native-engine.ts'
import {
	connectNativeClient,
	greet,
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
		client.write(encodeNodeSet(AUX1_DYN_MDL | 0, { type: 's', value: 'CMB' }))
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
		expect(emulator.get('/ch/40/dyn/mdl').value).toBe('COMP')
		const thr = 0x54279431

		client.write(encodeNodeRead(thr | 0))

		await expect
			.poll(() => parseEngine(client.received(ENGINE_CHANNEL)).filter((item) => 'id' in item && item.id === thr))
			.toEqual([{ kind: 'event', id: thr, value: -60 }])
	})
})

describe('tree changes, as a WING Compact on FW 3.1.1 sent them [TC]', () => {
	let listener: NativeClient

	beforeEach(async () => {
		listener = await connectNativeClient(emulator.nativePort)
		await greet(emulator, listener)
	})

	afterEach(() => {
		listener.close()
	})

	async function setNative(id: number, arg: NativeValue): Promise<void> {
		const set = emulator.waitFor({ address: 'native:set' }, { newOnly: true })
		client.write(encodeNodeSet(id | 0, arg))
		expect((await set).problem).toBeUndefined()
	}

	async function heard(change: () => void, bytes: number): Promise<string> {
		await new Promise((resolve) => setTimeout(resolve, 20))
		const before = listener.received(ENGINE_CHANNEL).length
		change()
		await expect.poll(() => listener.received(ENGINE_CHANNEL).length - before).toBeGreaterThanOrEqual(bytes)
		await new Promise((resolve) => setTimeout(resolve, 20))
		return listener.received(ENGINE_CHANNEL).subarray(before).toString('hex')
	}

	test('a model swap on /ch/40/dyn sends the new mdl and then every slot of the new model', async () => {
		emulator.edit('/ch/40/dyn/mdl', 'LA')
		await setNative(0x54279431, { type: 'f', value: 40 })
		await setNative(0x1d4d3d84, { type: 'f', value: 20 })
		await setNative(0x03efccaa, { type: 's', value: 'COMP' })
		emulator.edit('/ch/40/dyn/mdl', 'COMP')
		await setNative(0x54279431, { type: 'f', value: -10 })
		await setNative(0x1d4d3d84, { type: 'f', value: 3 })
		// The Emulator snaps att and rel to their steps, which the console did not: it sent 12.5 ms and 431655bf.
		await setNative(0x4ae8ef5b, { type: 'f', value: 13 })
		await setNative(0x8cf2c4d1, { type: 'f', value: 20 })
		await setNative(0x187e6ba4, { type: 'f', value: Buffer.from('431655c1', 'hex').readFloatBE(0) })
		await setNative(0x03efccaa, { type: 'i', value: 3 })
		await setNative(0x86c5c5f0, { type: 's', value: 'RMS' })
		await setNative(0xfba6fd4d, { type: 's', value: 'LOG' })
		await setNative(0x6f86f410, { type: 'i', value: 1 })

		const toLa = 'd797b873d6814c41 d754279431d542200000 d71d4d3d84d541a00000 d703efccaa83434f4d50'
		expect(await heard(() => emulator.edit('/ch/40/dyn/mdl', 'LA'), 38)).toBe(toLa.replaceAll(' ', ''))
		const toComp =
			'd797b873d683434f4d50 d754279431d5c1200000 d71d4d3d84d540400000 d74ae8ef5bd541500000 d78cf2c4d1d541a00000 ' +
			'd7187e6ba4d5431655c1 d703efccaa03 d786c5c5f082524d53 d7fba6fd4d824c4f47 d76f86f41001'
		expect(await heard(() => emulator.edit('/ch/40/dyn/mdl', 'COMP'), 90)).toBe(toComp.replaceAll(' ', ''))
	})

	test('a model swap on /fx/16 sends the new mdl and then every slot of the new model', async () => {
		emulator.edit('/fx/16/mdl', 'GEQ')

		const toDeesser =
			'd7171b97888444452d5332 d789a73e99d500000000 d708f73ddad500000000 d75bc6cf35d500000000 ' +
			'd7b4930600d500000000 d710c747338066 d76ebd6cc4817374'
		expect(await heard(() => emulator.edit('/fx/16/mdl', 'DE-S2'), 64)).toBe(toDeesser.replaceAll(' ', ''))
	})

	test('a native model swap on /aux/1/dyn, which only the native tree has, sends the same burst', async () => {
		await setNative(AUX1_DYN_MDL, { type: 's', value: 'CMB' })
		await setNative(0xb1800353, { type: 'f', value: -10 })

		const burst = await heard(() => client.write(encodeNodeSet(AUX1_DYN_MDL | 0, { type: 's', value: 'COMP' })), 20)

		expect(burst.startsWith('d745bbb1c983434f4d50d7b1800353d5c1200000')).toBe(true)
	})

	const CH40_IN_SET = 0x34cc6a0d
	const names = (records: DefinitionRecord[]): string[] => records.map((record) => record.name)

	test('$g and $vph go away from dd and reads with grp OFF and come back with the same ids, without events', async () => {
		emulator.edit('/ch/40/in/conn/grp', 'A')
		const withHeadamp = await define(CH40_IN_SET)
		const toOff = await heard(() => emulator.edit('/ch/40/in/conn/grp', 'OFF'), 9)
		const off = await define(CH40_IN_SET)
		const read = await request(client, 0xd7, ...hashBytes(0x105339a4), 0xdc, 0xd7, ...hashBytes(CH40_IN_SET), 0xdd)
		const toA = await heard(() => emulator.edit('/ch/40/in/conn/grp', 'A'), 7)

		expect(names(withHeadamp)).toEqual([
			'$mode',
			'srcauto',
			'altsrc',
			'inv',
			'trim',
			'bal',
			'$g',
			'$vph',
			'dlymode',
			'dly',
			'dlyon',
		])
		expect(idsByName(withHeadamp)).toMatchObject({ $g: '105339a4', $vph: 'dc745ce8' })
		expect(names(off)).toEqual(['$mode', 'srcauto', 'altsrc', 'inv', 'trim', 'bal', 'dlymode', 'dly', 'dlyon'])
		expect(read.filter((item) => item.kind === 'event')).toEqual([])
		expect(idsByName(await define(CH40_IN_SET))).toEqual(idsByName(withHeadamp))
		expect(toOff).toBe('d7312e110e824f4646')
		expect(toA).toBe('d7312e110e8041')
	})

	test('an input the capture saw with grp OFF gets $g and $vph too, with ids that stay', async () => {
		const ch10InSet = 0xb874ff2b
		emulator.edit('/ch/10/in/conn/grp', 'A')
		const first = idsByName(await define(ch10InSet))
		emulator.edit('/ch/10/in/conn/grp', 'OFF')
		emulator.edit('/ch/10/in/conn/grp', 'A')
		const again = await define(ch10InSet)

		expect(names(again)).toEqual(expect.arrayContaining(['$g', '$vph']))
		expect(idsByName(again)).toEqual(first)
	})
})

describe('the scene list [CAP]', () => {
	const CTL_LIB = 0xf902ba16
	const SCENES = 0xebd73de7

	const enumItems = (record: DefinitionRecord): { item: string; longitem: string }[] => {
		const { data } = record
		let at = 2
		const text = (): string => {
			const length = data[at]
			at += 1 + length
			return data.subarray(at - length, at).toString('utf8')
		}
		return Array.from({ length: data.readUInt16BE(0) }, () => ({ item: text(), longitem: text() }))
	}

	beforeEach(async () => {
		client.close()
		await emulator.stop()
		emulator = await startEmulator({ state: { '/$ctl/lib/$scenes': 'Intro, Verse, Chorus' } })
		client = await connectNativeClient(emulator.nativePort)
	})

	test('a dd on /$ctl/lib lists the scenes as the enum items of $scenes, each a SNAP', async () => {
		const scenes = (await define(CTL_LIB)).find((record) => record.name === '$scenes')!

		expect(enumItems(scenes)).toEqual([
			{ item: 'Intro', longitem: 'SNAP' },
			{ item: 'Verse', longitem: 'SNAP' },
			{ item: 'Chorus', longitem: 'SNAP' },
		])
	})

	test('a native read of $scenes gives the first scene name only', async () => {
		client.write(encodeNodeRead(SCENES | 0))

		await expect
			.poll(() => parseEngine(client.received(ENGINE_CHANNEL)).filter((item) => 'id' in item && item.id === SCENES))
			.toEqual([{ kind: 'event', id: SCENES, value: 'Intro' }])
	})
})
