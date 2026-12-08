import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { startEmulator, type Emulator } from '../index.ts'
import { encodeNative } from '../native.ts'
import {
	answer,
	connectClient,
	connectNativeClient,
	definitions,
	greet,
	parseEngine,
	request,
	sendApplied,
	type DefinitionRecord,
	type EngineItem,
	type NativeClient,
	type TestClient,
} from './client.ts'

// Native change events for Custom Controls. WRP V3.0.5-1 p.91: an open native connection receives the changes made at
// the console without a subscription; p.82-85 give the engine channel, its tokens and the definition record. No
// console was observed doing this for `val` yet (surface research Q1/C2), so these tests pin the Emulator's model.

const BU = '/$ctl/user/U1/1/bu'
const ENGINE = 1
const KEEP_ALIVE = Uint8Array.of(0xdf, 0xd1)

let emulator: Emulator
let module: TestClient
const natives: NativeClient[] = []

beforeEach(async () => {
	emulator = await startEmulator()
	module = await connectClient(emulator.port)
})

afterEach(async () => {
	natives.splice(0).forEach((client) => client.close())
	await module.close()
	await emulator.stop()
})

async function connect(): Promise<NativeClient> {
	const accepted = emulator.waitFor({ address: 'meters:connect' }, { newOnly: true })
	const client = await connectNativeClient(emulator.nativePort)
	natives.push(client)
	await accepted
	await greet(emulator, client)
	return client
}

const engine = (...bytes: number[]): Buffer => encodeNative(ENGINE, Uint8Array.from(bytes))
const name = (text: string): number[] => [0xc0 + text.length - 1, ...Buffer.from(text)]
const hashBytes = (id: number): number[] => [(id >>> 24) & 0xff, (id >>> 16) & 0xff, (id >>> 8) & 0xff, id & 0xff]

/** Walks from the root to `/$ctl/user/U1/1/bu` by name and asks for its definition. */
async function defineButton(client: NativeClient): Promise<DefinitionRecord[]> {
	const path = ['$ctl', 'user', 'U1', '1', 'bu'].flatMap(name)
	return definitions(await request(client, 0xda, ...path, 0xdd))
}

async function events(client: NativeClient, count: number): Promise<EngineItem[]> {
	for (let turn = 0; turn < 2000; turn++) {
		const all = parseEngine(client.received(ENGINE)).filter((item) => item.kind === 'event')
		if (all.length >= count) return all
		await new Promise((resolve) => setImmediate(resolve))
	}
	throw new Error(`Fewer than ${count} native events arrived`)
}

describe('change events', () => {
	test('a native client that only keeps alive gets the press, and the OSC holder still gets its event', async () => {
		emulator.edit(`${BU}/mode`, 'MIDICCP')
		const client = await connect()
		client.write(KEEP_ALIVE)
		module.send('/*S')
		await sendApplied(emulator, module, '/?')
		await module.quiet()

		emulator.press(BU)

		expect(await events(client, 1)).toMatchObject([{ kind: 'event', value: 127 }])
		expect(await module.quiet()).toEqual([{ address: `${BU}/val`, args: [{ type: 'i', value: 127 }] }])
	})

	test('every console-side change goes to every native client on the path and its twin, with or without an OSC holder', async () => {
		const first = await connect()
		const second = await connect()

		emulator.edit('/ch/1/mute', '1')

		for (const client of [first, second]) expect(await events(client, 2)).toMatchObject([{ value: 1 }, { value: 1 }])
		expect(emulator.log.filter((entry) => entry.address === 'native:event')).toHaveLength(4)
		expect(emulator.log.find((entry) => entry.address === 'native:event')).toMatchObject({
			direction: 'out',
			args: [
				{ type: 's', value: '/ch/1/mute' },
				{ type: 'i', value: 1 },
			],
		})
	})

	test('an OSC client Set is pushed natively, a silenced Emulator pushes nothing', async () => {
		const client = await connect()
		const other = await connectClient(emulator.port)
		try {
			await sendApplied(emulator, other, '/ch/1/mute', { type: 'i', value: 1 })
			emulator.silence(true)
			emulator.edit('/ch/1/mute', '0')
			emulator.silence(false)
			emulator.edit('/ch/2/mute', '1')

			expect(await events(client, 4)).toHaveLength(4)
			expect(emulator.log.filter((entry) => entry.address === 'native:event')).toHaveLength(4)
		} finally {
			await other.close()
		}
	})
})

describe('definitions', () => {
	test('a walk to a MIDICCP button lists its children with stable ids, and the press event uses the val id', async () => {
		const client = await connect()
		expect((await defineButton(client)).map((record) => record.name)).toEqual(['mode', 'name', '$fname'])

		emulator.edit(`${BU}/mode`, 'MIDICCP')
		expect(await events(client, 1)).toMatchObject([{ value: 'MIDICCP' }])
		const records = await defineButton(client)
		expect(records.map((record) => record.name)).toEqual(['mode', 'name', '$fname', 'ch', 'cc', 'val'])
		expect(records.map((record) => record.index)).toEqual([0, 0, 0, 1, 2, 3])
		expect(new Set(records.map((record) => record.parent)).size).toBe(1)
		expect(new Set(records.map((record) => record.id)).size).toBe(6)

		const val = records[5]
		expect(val.flags).toBe(0x40)
		expect([val.data.readInt32BE(0), val.data.readInt32BE(4)]).toEqual([0, 127])
		const mode = records[0]
		expect(mode.flags >> 4).toBe(5)
		expect(mode.data.readUInt16BE(0)).toBe(33)
		expect(records[2].flags & 0x200).toBe(0x200)

		expect((await defineButton(client)).map((record) => record.id)).toEqual(records.map((record) => record.id))

		emulator.press(BU)
		expect((await events(client, 2))[1]).toEqual({ kind: 'event', id: val.id, value: 127 })
	})

	test('a node selected by its id and by index answers the same records', async () => {
		const client = await connect()
		emulator.edit(`${BU}/mode`, 'MIDINP')
		const byName = await defineButton(client)
		const parent = byName[0].parent

		expect(definitions(await request(client, 0xd7, ...hashBytes(parent), 0xdd))).toEqual(byName)
		expect(byName.map((record) => record.name)).toEqual(['mode', 'name', '$fname', 'ch', 'note', 'val'])

		// Index 6 of the button is val, a leaf, which has no children to define.
		expect(await request(client, 0x40 + 5, 0xdd)).toEqual([{ kind: 'end' }])
	})

	test('parses a walk written one byte at a time', async () => {
		const client = await connect()
		const whole = await defineButton(client)

		const before = client.received(ENGINE).length
		const defined = emulator.waitFor({ address: 'native:define' }, { newOnly: true })
		for (const byte of engine(0xda, ...['$ctl', 'user', 'U1', '1', 'bu'].flatMap(name), 0xdd)) {
			client.write(Uint8Array.of(byte))
			await new Promise((resolve) => setImmediate(resolve))
		}
		expect(await defined).toMatchObject({
			args: [
				{ type: 's', value: BU },
				{ type: 'i', value: 3 },
			],
		})
		expect(definitions(await answer(client, before))).toEqual(whole)
	})

	test('an unknown name or id is logged and leaves the client where it was', async () => {
		const client = await connect()
		const logged = emulator.waitFor({ address: 'native:select' }, { newOnly: true })
		client.write(engine(0xda, ...name('nope')))
		expect(await logged).toMatchObject({ args: [{ type: 's', value: '/nope' }], problem: 'unknown' })

		const unknownId = emulator.waitFor({ address: 'native:select' }, { newOnly: true })
		client.write(engine(0xd7, 0x12, 0x34, 0x56, 0x78))
		expect(await unknownId).toMatchObject({ args: [{ type: 's', value: '#12345678' }], problem: 'unknown' })
	})

	test('a value token at the root is logged as ignored', async () => {
		const client = await connect()
		const logged = emulator.waitFor({ address: 'native:token' }, { newOnly: true })
		client.write(engine(0x01))
		expect(await logged).toMatchObject({ args: [{ type: 'i', value: 0x01 }], problem: 'ignored' })
	})
})

describe('connections', () => {
	test('status counts the native clients', async () => {
		expect(emulator.status().nativeClients).toBeUndefined()
		await connect()
		await connect()
		expect(emulator.status().nativeClients).toBe(2)
	})

	test('a restart closes native event clients', async () => {
		const client = await connect()
		emulator.restart(50)
		await client.closed
	})

	test('refuse closes native event clients', async () => {
		const client = await connect()
		await emulator.meterFault('refuse')
		await client.closed
		await emulator.meterFault('none')
	})
})
