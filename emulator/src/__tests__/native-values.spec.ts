import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { startEmulator, type Emulator } from '../index.ts'
import { connectClient, connectNativeClient, sendApplied, type NativeClient, type TestClient } from './client.ts'
import {
	createEngineReader,
	encodeNodeRead,
	encodeNodeSet,
	escape,
	type EngineMessage,
} from '../../../src/native/protocol.ts'

const ENGINE = 1
let MUTE_40: number
let FADER_40: number
let EFFECTIVE_MUTE_40: number
let EFFECTIVE_FADER_40: number

let emulator: Emulator
let module: TestClient
const natives: NativeClient[] = []

beforeEach(async () => {
	emulator = await startEmulator()
	module = await connectClient(emulator.port)
	const ids = await idsUnder('/ch/40')
	MUTE_40 = ids.get('mute')!
	FADER_40 = ids.get('fdr')!
	EFFECTIVE_MUTE_40 = ids.get('$mute')!
	EFFECTIVE_FADER_40 = ids.get('$fdr')!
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

/** The engine-channel bytes re-framed, since the test client hands them over unframed and unescaped. */
function messages(client: NativeClient): EngineMessage[] {
	return createEngineReader().push(Buffer.of(0xdf, 0xd0 + ENGINE, ...escape([...client.received(ENGINE)])))
}

function values(client: NativeClient): { id: number; value: unknown }[] {
	return messages(client).flatMap((m) => (m.kind === 'value' ? [{ id: m.id, value: m.value }] : []))
}

async function valuesFrom(client: NativeClient, count: number): Promise<{ id: number; value: unknown }[]> {
	for (let turn = 0; turn < 2000; turn++) {
		const all = values(client)
		if (all.length >= count) return all
		await new Promise((resolve) => setImmediate(resolve))
	}
	throw new Error(`Fewer than ${count} native values arrived`)
}

async function idsUnder(path: string): Promise<Map<string, number>> {
	const client = await connect()
	const names = path
		.split('/')
		.filter(Boolean)
		.flatMap((name) => [0xc0 + name.length - 1, ...Buffer.from(name, 'latin1')])
	client.write(Buffer.of(0xdf, 0xd0 + ENGINE, ...escape([0xda, ...names, 0xdd])))
	for (let turn = 0; turn < 2000; turn++) {
		const reply = messages(client)
		if (reply.some((m) => m.kind === 'end')) {
			return new Map(reply.flatMap((m) => (m.kind === 'definition' ? [[m.definition.name, m.definition.id]] : [])))
		}
		await new Promise((resolve) => setImmediate(resolve))
	}
	throw new Error(`No definitions of ${path} arrived`)
}
describe('native reads and sets by the ids from definition requests', () => {
	test('a read answers the value with the node id and an end token', async () => {
		emulator.edit('/ch/40/fdr', '-12.5')
		const client = await connect()

		client.write(encodeNodeRead(FADER_40))

		expect(await valuesFrom(client, 1)).toEqual([{ id: FADER_40, value: { type: 'f', value: -12.5 } }])
		expect(client.received(ENGINE).at(-1)).toBe(0xde)
	})

	test('a set changes the value, reaches the OSC holder on the path and its twin, and is not echoed', async () => {
		const setter = await connect()
		const other = await connect()
		module.send('/*S')
		await sendApplied(emulator, module, '/?')
		await module.quiet()

		const set = emulator.waitFor({ address: 'native:set' }, { newOnly: true })
		setter.write(encodeNodeSet(MUTE_40, { type: 'i', value: 1 })!)
		await set

		expect(emulator.get('/ch/40/mute').value).toBe(1)
		expect(await valuesFrom(other, 2)).toEqual([
			{ id: MUTE_40, value: { type: 'i', value: 1 } },
			{ id: EFFECTIVE_MUTE_40, value: { type: 'i', value: 1 } },
		])
		expect((await module.quiet()).map((message) => message.address)).toEqual(['/ch/40/mute', '/ch/40/$mute'])
		expect(values(setter)).toEqual([])
	})

	test('a click toggles an int and is echoed to the setter', async () => {
		const setter = await connect()
		const other = await connect()

		const set = emulator.waitFor({ address: 'native:set' }, { newOnly: true })
		setter.write(encodeNodeSet(MUTE_40, { type: 'i', value: -1 })!)
		await set

		expect(emulator.get('/ch/40/mute').value).toBe(1)
		expect(await valuesFrom(setter, 1)).toEqual([{ id: MUTE_40, value: { type: 'i', value: 1 } }])
		expect(await valuesFrom(other, 2)).toEqual([
			{ id: MUTE_40, value: { type: 'i', value: 1 } },
			{ id: EFFECTIVE_MUTE_40, value: { type: 'i', value: 1 } },
		])

		const again = emulator.waitFor({ address: 'native:set' }, { newOnly: true })
		setter.write(encodeNodeSet(MUTE_40, { type: 'i', value: -1 })!)
		await again
		expect(emulator.get('/ch/40/mute').value).toBe(0)
	})

	test('a change at the console reaches native clients on the path and its $ twin', async () => {
		const client = await connect()

		emulator.edit('/ch/40/fdr', '-3')

		expect(await valuesFrom(client, 2)).toEqual([
			{ id: FADER_40, value: { type: 'f', value: -3 } },
			{ id: EFFECTIVE_FADER_40, value: { type: 'f', value: -3 } },
		])
	})

	test('a read of a $ twin answers the value of its path until the twin itself is changed', async () => {
		emulator.edit('/ch/40/fdr', '-12.5')
		const client = await connect()

		client.write(encodeNodeRead(EFFECTIVE_FADER_40))
		expect(await valuesFrom(client, 1)).toEqual([{ id: EFFECTIVE_FADER_40, value: { type: 'f', value: -12.5 } }])

		emulator.edit('/ch/40/$fdr', '-20')
		client.write(encodeNodeRead(EFFECTIVE_FADER_40))
		expect((await valuesFrom(client, 3)).at(-1)).toEqual({ id: EFFECTIVE_FADER_40, value: { type: 'f', value: -20 } })
	})

	test('a set of a $ twin is refused as read-only', async () => {
		const client = await connect()
		const set = emulator.waitFor({ address: 'native:set' }, { newOnly: true })
		client.write(encodeNodeSet(EFFECTIVE_MUTE_40, { type: 'i', value: 1 })!)

		expect((await set).problem).toBe('read-only')
		expect(emulator.get('/ch/40/$mute').value).toBe(0)
	})

	test('a fader set takes dB', async () => {
		const client = await connect()
		const set = emulator.waitFor({ address: 'native:set' }, { newOnly: true })
		client.write(encodeNodeSet(FADER_40, { type: 'f', value: -6 })!)
		await set
		expect(emulator.get('/ch/40/fdr').ascii).toBe('-6.0')
	})
})
