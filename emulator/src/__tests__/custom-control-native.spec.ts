import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { startEmulator, type Emulator } from '../index.ts'
import { encodeNative } from '../native.ts'
import { connectClient, connectNativeClient, sendApplied, type NativeClient, type TestClient } from './client.ts'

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
	return client
}

const engine = (...bytes: number[]): Buffer => encodeNative(ENGINE, Uint8Array.from(bytes))
const name = (text: string): number[] => [0xc0 + text.length - 1, ...Buffer.from(text)]
const hashBytes = (id: number): number[] => [(id >>> 24) & 0xff, (id >>> 16) & 0xff, (id >>> 8) & 0xff, id & 0xff]

interface DefinitionRecord {
	kind: 'definition'
	parent: number
	id: number
	index: number
	name: string
	flags: number
	data: Buffer
}
type EngineItem = DefinitionRecord | { kind: 'event'; id: number; value: number | string } | { kind: 'end' }

/** Reads definition records, `0xd7` events with an int or short string, and end markers, as a client would. */
function parseEngine(bytes: Buffer): EngineItem[] {
	const items: EngineItem[] = []
	let i = 0
	while (i < bytes.length) {
		const token = bytes[i++]
		if (token === 0xde) {
			items.push({ kind: 'end' })
		} else if (token === 0xdf) {
			const length = bytes.readUInt16BE(i)
			const body = bytes.subarray(i + 2, i + 2 + length)
			i += 2 + length
			const nameLength = body[10]
			const longNameLength = body[11 + nameLength]
			const flagsAt = 12 + nameLength + longNameLength
			items.push({
				kind: 'definition',
				parent: body.readUInt32BE(0),
				id: body.readUInt32BE(4),
				index: body.readUInt16BE(8),
				name: body.subarray(11, 11 + nameLength).toString('latin1'),
				flags: body.readUInt16BE(flagsAt),
				data: body.subarray(flagsAt + 2),
			})
		} else if (token === 0xd7) {
			const id = bytes.readUInt32BE(i)
			const value = bytes[i + 4]
			if (value <= 0x3f) {
				items.push({ kind: 'event', id, value })
				i += 5
			} else if (value === 0xd3) {
				items.push({ kind: 'event', id, value: bytes.readInt16BE(i + 5) })
				i += 7
			} else if (value >= 0x80 && value <= 0xbf) {
				const length = value - 0x80 + 1
				items.push({ kind: 'event', id, value: bytes.subarray(i + 5, i + 5 + length).toString('latin1') })
				i += 5 + length
			} else {
				throw new Error(`Unexpected value token ${value.toString(16)}`)
			}
		} else {
			throw new Error(`Unexpected token ${token.toString(16)} at ${i - 1}`)
		}
	}
	return items
}

/** Sends engine tokens that end in a definition request and resolves with everything up to its end marker. */
async function request(client: NativeClient, ...bytes: number[]): Promise<EngineItem[]> {
	const before = client.received(ENGINE).length
	client.write(engine(...bytes))
	return answer(client, before)
}

/** Everything received from byte `before` on, once it ends with an end marker. */
async function answer(client: NativeClient, before: number): Promise<EngineItem[]> {
	for (let turn = 0; turn < 2000; turn++) {
		const received = client.received(ENGINE).subarray(before)
		// A record split across TCP chunks does not parse yet.
		const items = received.length > 0 && received.at(-1) === 0xde ? tryParse(received) : undefined
		if (items?.at(-1)?.kind === 'end') return items
		await new Promise((resolve) => setImmediate(resolve))
	}
	throw new Error('The definition request was not answered')
}

function tryParse(bytes: Buffer): EngineItem[] | undefined {
	try {
		return parseEngine(bytes)
	} catch {
		return undefined
	}
}

const definitions = (items: EngineItem[]): DefinitionRecord[] =>
	items.filter((item): item is DefinitionRecord => item.kind === 'definition')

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
		expect(records.map((record) => record.index)).toEqual([1, 2, 3, 4, 5, 6])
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

	test('value tokens and data requests are logged as ignored', async () => {
		const client = await connect()
		const logged = emulator.waitFor({ address: 'native:token' }, { newOnly: true })
		client.write(engine(0xdc))
		expect(await logged).toMatchObject({ args: [{ type: 'i', value: 0xdc }], problem: 'ignored' })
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
