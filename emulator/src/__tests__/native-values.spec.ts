import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { startEmulator, type Emulator } from '../index.ts'
import { connectClient, connectNativeClient, greet, sendApplied, type NativeClient, type TestClient } from './client.ts'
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

async function connect({ silent = false } = {}): Promise<NativeClient> {
	const accepted = emulator.waitFor({ address: 'meters:connect' }, { newOnly: true })
	const client = await connectNativeClient(emulator.nativePort)
	natives.push(client)
	await accepted
	if (!silent) await greet(emulator, client)
	return client
}

/** The engine-channel bytes re-framed, since the test client hands them over unframed and unescaped. */
function messages(client: NativeClient): EngineMessage[] {
	return createEngineReader().push(
		Buffer.concat([Buffer.of(0xdf, 0xd0 + ENGINE), Buffer.from(escape([...client.received(ENGINE)]))]),
	)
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

async function replyFrom(client: NativeClient): Promise<EngineMessage[]> {
	for (let turn = 0; turn < 2000; turn++) {
		const reply = messages(client)
		if (reply.some((m) => m.kind === 'end')) return reply
		await new Promise((resolve) => setImmediate(resolve))
	}
	throw new Error('No end token arrived')
}

function stepFrame(id: number, steps: number): Buffer {
	const bytes = Buffer.alloc(7)
	bytes[0] = 0xd7
	bytes.writeInt32BE(id, 1)
	bytes[5] = 0xd9
	bytes.writeInt8(steps, 6)
	return Buffer.of(0xdf, 0xd0 + ENGINE, ...escape([...bytes]))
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

	test('a reply is logged as sent', async () => {
		const client = await connect()

		client.write(encodeNodeRead(FADER_40))
		await valuesFrom(client, 1)

		expect(emulator.log.findLast((entry) => entry.direction === 'out')).toMatchObject({ address: 'native:reply' })
	})

	test('a set changes the value, reaches the OSC holder on the path and its twin, and echoes only the twin', async () => {
		const setter = await connect()
		const other = await connect()
		module.send('/*S')
		await sendApplied(emulator, module, '/?')
		await module.quiet()

		const set = emulator.waitFor({ address: 'native:set' }, { newOnly: true })
		setter.write(encodeNodeSet(MUTE_40, { type: 'i', value: 1 }))
		await set

		expect(emulator.get('/ch/40/mute').value).toBe(1)
		expect(await valuesFrom(other, 2)).toEqual([
			{ id: MUTE_40, value: { type: 'i', value: 1 } },
			{ id: EFFECTIVE_MUTE_40, value: { type: 'i', value: 1 } },
		])
		expect((await module.quiet()).map((message) => message.address)).toEqual(['/ch/40/mute', '/ch/40/$mute'])
		expect(values(setter)).toEqual([{ id: EFFECTIVE_MUTE_40, value: { type: 'i', value: 1 } }])
	})

	test('a click toggles an int and is echoed to the setter', async () => {
		const setter = await connect()
		const other = await connect()

		const set = emulator.waitFor({ address: 'native:set' }, { newOnly: true })
		setter.write(encodeNodeSet(MUTE_40, { type: 'click' }))
		await set

		expect(emulator.get('/ch/40/mute').value).toBe(1)
		expect(await valuesFrom(setter, 2)).toEqual([
			{ id: MUTE_40, value: { type: 'i', value: 1 } },
			{ id: EFFECTIVE_MUTE_40, value: { type: 'i', value: 1 } },
		])
		expect(await valuesFrom(other, 2)).toEqual([
			{ id: MUTE_40, value: { type: 'i', value: 1 } },
			{ id: EFFECTIVE_MUTE_40, value: { type: 'i', value: 1 } },
		])

		const again = emulator.waitFor({ address: 'native:set' }, { newOnly: true })
		setter.write(encodeNodeSet(MUTE_40, { type: 'click' }))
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

	test('a set of a $ twin is ignored and sends its current value to the setter only', async () => {
		emulator.edit('/ch/40/fdr', '-13')
		const setter = await connect()
		const other = await connect()
		const set = emulator.waitFor({ address: 'native:set' }, { newOnly: true })
		setter.write(encodeNodeSet(EFFECTIVE_FADER_40, { type: 'f', value: -20 }))

		expect((await set).problem).toBe('read-only')
		expect(await valuesFrom(setter, 1)).toEqual([{ id: EFFECTIVE_FADER_40, value: { type: 'f', value: -13 } }])
		expect(emulator.get('/ch/40/$fdr').value).toBe(-13)
		expect(values(other)).toEqual([])
	})

	test("a set of a send's pan is refused while its pan link is on and applies with it off", async () => {
		const pan = (await idsUnder('/ch/40/send/16')).get('pan')!
		const client = await connect()
		emulator.edit('/ch/40/send/16/plink', '1')
		const linked = emulator.waitFor({ address: 'native:set' }, { newOnly: true })
		client.write(encodeNodeSet(pan, { type: 'f', value: -100 }))
		expect((await linked).problem).toBe('read-only')

		emulator.edit('/ch/40/send/16/plink', '0')
		const unlinked = emulator.waitFor({ address: 'native:set' }, { newOnly: true })
		client.write(encodeNodeSet(pan, { type: 'f', value: -100 }))
		expect((await unlinked).problem).toBeUndefined()
		expect(emulator.get('/ch/40/send/16/pan').value).toBe(-100)
	})

	test('a set of a $ twin to the value it holds sends nothing', async () => {
		const client = await connect()
		const set = emulator.waitFor({ address: 'native:set' }, { newOnly: true })
		client.write(encodeNodeSet(EFFECTIVE_MUTE_40, { type: 'i', value: 0 }))

		expect((await set).problem).toBe('read-only')
		client.write(encodeNodeRead(MUTE_40))
		await replyFrom(client)
		expect(values(client)).toEqual([{ id: MUTE_40, value: { type: 'i', value: 0 } }])
	})

	test('a step moves an int by its steps and is echoed to the setter', async () => {
		const setter = await connect()
		const set = emulator.waitFor({ address: 'native:set' }, { newOnly: true })
		setter.write(stepFrame(MUTE_40, 1))
		await set

		expect(emulator.get('/ch/40/mute').value).toBe(1)
		expect(await valuesFrom(setter, 2)).toEqual([
			{ id: MUTE_40, value: { type: 'i', value: 1 } },
			{ id: EFFECTIVE_MUTE_40, value: { type: 'i', value: 1 } },
		])
	})

	test('a step moves a stepped float by whole steps, down for a negative count', async () => {
		const mix = (await idsUnder('/ch/40/eq')).get('mix')!
		emulator.edit('/ch/40/eq/mix', '100')
		const client = await connect()
		const set = emulator.waitFor({ address: 'native:set' }, { newOnly: true })
		client.write(stepFrame(mix, -3))
		await set

		expect(emulator.get('/ch/40/eq/mix').value).toBe(97)
		expect(await valuesFrom(client, 1)).toEqual([{ id: mix, value: { type: 'f', value: 97 } }])
	})

	test('a fader set takes dB', async () => {
		const client = await connect()
		const set = emulator.waitFor({ address: 'native:set' }, { newOnly: true })
		client.write(encodeNodeSet(FADER_40, { type: 'f', value: -6 }))
		await set
		expect(emulator.get('/ch/40/fdr').ascii).toBe('-6.0')
	})
})

describe('native reads of nodes and unknown ids', () => {
	test('a read of an unknown id answers a bare end token', async () => {
		const client = await connect()

		client.write(encodeNodeRead(0x12345678))

		expect(await replyFrom(client)).toEqual([{ kind: 'end' }])
	})

	test('a read of a node answers every leaf below it and one end token', async () => {
		emulator.edit('/ch/40/fdr', '-12.5')
		const strip = (await idsUnder('/ch')).get('40')!
		const client = await connect()

		client.write(encodeNodeRead(strip))

		const reply = await replyFrom(client)
		expect(reply.filter((m) => m.kind === 'end')).toHaveLength(1)
		expect(reply.at(-1)).toEqual({ kind: 'end' })
		expect(reply).toContainEqual({ kind: 'value', id: FADER_40, value: { type: 'f', value: -12.5 } })
		expect(reply).toContainEqual({ kind: 'value', id: MUTE_40, value: { type: 'i', value: 0 } })
		expect(reply.filter((m) => m.kind === 'value').length).toBeGreaterThan(100)
	})

	test('a read of the root answers every leaf of the tree and one end token', async () => {
		emulator.edit('/ch/40/mute', '1')
		const client = await connect()

		client.write(Buffer.of(0xdf, 0xd0 + ENGINE, 0xda, 0xdc))

		const reply = await replyFrom(client)
		expect(reply.filter((m) => m.kind === 'end')).toHaveLength(1)
		expect(reply).toContainEqual({ kind: 'value', id: MUTE_40, value: { type: 'i', value: 1 } })
		expect(reply.filter((m) => m.kind === 'value').length).toBeGreaterThan(10_000)
	})

	test('a connection that has sent nothing gets no change events', async () => {
		const silent = await connect({ silent: true })
		const other = await connect()

		emulator.edit('/ch/40/fdr', '-3')

		await valuesFrom(other, 2)
		expect(values(silent)).toEqual([])
	})
})

describe('native ints with a non-zero minimum carry the console value, not the OSC int', () => {
	test('a read of a colour answers the colour the console shows', async () => {
		emulator.edit('/ch/40/col', '5')
		const col = (await idsUnder('/ch/40')).get('col')!
		const client = await connect()

		client.write(encodeNodeRead(col))

		expect(await valuesFrom(client, 1)).toEqual([{ id: col, value: { type: 'i', value: 5 } }])
	})
	test('a change of the selected channel reaches native clients as the channel number', async () => {
		const selidx = (await idsUnder('/$ctl/$stat')).get('selidx')!
		const client = await connect()

		emulator.edit('/$ctl/$stat/selidx', '40')

		expect(await valuesFrom(client, 1)).toEqual([{ id: selidx, value: { type: 'i', value: 40 } }])
	})
	test('a set of sends on fader takes the channel number and reaches other native clients as it', async () => {
		const sof = (await idsUnder('/$ctl/$stat')).get('sof')!
		const setter = await connect()
		const other = await connect()

		const set = emulator.waitFor({ address: 'native:set' }, { newOnly: true })
		setter.write(encodeNodeSet(sof, { type: 'i', value: 40 }))
		await set

		expect(emulator.get('/$ctl/$stat/sof').ascii).toBe('40')
		expect(await valuesFrom(other, 1)).toEqual([{ id: sof, value: { type: 'i', value: 40 } }])
	})
	test('a set of a colour takes the colour the console shows, while OSC still reads it one lower', async () => {
		const ids = await idsUnder('/ch/40')
		const setter = await connect()
		const other = await connect()

		const set = emulator.waitFor({ address: 'native:set' }, { newOnly: true })
		setter.write(encodeNodeSet(ids.get('col')!, { type: 'i', value: 1 }))
		await set

		expect(emulator.get('/ch/40/col').ascii).toBe('1')
		expect(await valuesFrom(other, 2)).toEqual([
			{ id: ids.get('col')!, value: { type: 'i', value: 1 } },
			{ id: ids.get('$col')!, value: { type: 'i', value: 1 } },
		])
		module.send('/ch/40/col')
		expect((await module.next()).args).toEqual([
			{ type: 's', value: '1' },
			{ type: 'f', value: 0 },
			{ type: 'i', value: 0 },
		])
	})

	test('a colour changed at the console reaches native clients as the colour it shows', async () => {
		const ids = await idsUnder('/ch/40')
		const client = await connect()

		emulator.edit('/ch/40/col', '7')

		expect(await valuesFrom(client, 2)).toEqual([
			{ id: ids.get('col')!, value: { type: 'i', value: 7 } },
			{ id: ids.get('$col')!, value: { type: 'i', value: 7 } },
		])
	})

	test('a read of the root answers a colour as the console shows it', async () => {
		emulator.edit('/ch/40/col', '3')
		const col = (await idsUnder('/ch/40')).get('col')!
		const client = await connect()

		client.write(Buffer.of(0xdf, 0xd0 + ENGINE, 0xda, 0xdc))

		expect(await replyFrom(client)).toContainEqual({ kind: 'value', id: col, value: { type: 'i', value: 3 } })
	})

	test('a read of the selected channel answers the channel number', async () => {
		emulator.edit('/$ctl/$stat/selidx', '40')
		const selidx = (await idsUnder('/$ctl/$stat')).get('selidx')!
		const client = await connect()

		client.write(encodeNodeRead(selidx))

		expect(await valuesFrom(client, 1)).toEqual([{ id: selidx, value: { type: 'i', value: 40 } }])
	})

	test('a set of the selected channel takes the channel number', async () => {
		const selidx = (await idsUnder('/$ctl/$stat')).get('selidx')!
		const client = await connect()

		const set = emulator.waitFor({ address: 'native:set' }, { newOnly: true })
		client.write(encodeNodeSet(selidx, { type: 'i', value: 40 }))
		await set

		expect(emulator.get('/$ctl/$stat/selidx').ascii).toBe('40')
	})

	test('a read of sends on fader answers the channel number', async () => {
		emulator.edit('/$ctl/$stat/sof', '40')
		const sof = (await idsUnder('/$ctl/$stat')).get('sof')!
		const client = await connect()

		client.write(encodeNodeRead(sof))

		expect(await valuesFrom(client, 1)).toEqual([{ id: sof, value: { type: 'i', value: 40 } }])
	})

	test('sends on fader changed at the console reaches native clients as the channel number', async () => {
		const sof = (await idsUnder('/$ctl/$stat')).get('sof')!
		const client = await connect()

		emulator.edit('/$ctl/$stat/sof', '-1')

		expect(await valuesFrom(client, 1)).toEqual([{ id: sof, value: { type: 'i', value: -1 } }])
	})

	test('an int with a minimum of 0 reads, sets and reaches other native clients as it is', async () => {
		const icon = (await idsUnder('/ch/40')).get('icon')!
		const setter = await connect()
		const other = await connect()

		const set = emulator.waitFor({ address: 'native:set' }, { newOnly: true })
		setter.write(encodeNodeSet(icon, { type: 'i', value: 12 }))
		await set
		expect(emulator.get('/ch/40/icon').ascii).toBe('12')
		expect((await valuesFrom(other, 1))[0]).toEqual({ id: icon, value: { type: 'i', value: 12 } })

		const reader = await connect()
		reader.write(encodeNodeRead(icon))
		expect(await valuesFrom(reader, 1)).toEqual([{ id: icon, value: { type: 'i', value: 12 } }])
	})
})
