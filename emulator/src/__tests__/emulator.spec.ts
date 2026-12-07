import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { startEmulator, type Emulator } from '../index.ts'
import { connectClient, sendApplied, type TestClient } from './client.ts'

let emulator: Emulator
let client: TestClient

beforeEach(async () => {
	emulator = await startEmulator()
	client = await connectClient(emulator.port)
})

afterEach(async () => {
	await client.close()
	await emulator.stop()
})

describe('discovery', () => {
	test('answers /? on /* with the console identity', async () => {
		client.send('/?')

		expect(await client.next()).toEqual({
			address: '/*',
			args: [{ type: 's', value: 'WING,127.0.0.1,WING-EMU,wing-compact,EMU-0000001,3.0.5' }],
		})
	})

	test('answers a tagless /? as well', async () => {
		client.sendRaw(Buffer.from('/?\0\0'))

		expect((await client.next()).address).toBe('/*')
	})

	test('reports an interface address, not the wildcard, when bound to every interface', async () => {
		const wildcard = await startEmulator({ host: '0.0.0.0' })
		const wildcardClient = await connectClient(wildcard.port)
		wildcardClient.send('/?')

		const [, address] = String((await wildcardClient.next()).args[0].value).split(',')
		expect(address).not.toBe('0.0.0.0')
		expect(address).toMatch(/^\d+\.\d+\.\d+\.\d+$/)
		await wildcardClient.close()
		await wildcard.stop()
	})
})

describe('stop', () => {
	test('closes the socket', async () => {
		await emulator.stop()
		client.send('/?')

		expect(await client.quiet()).toEqual([])
	})
})

describe('get', () => {
	test('a float leaf replies ,sff with ascii, raw and value on the asked address', async () => {
		client.send('/ch/1/fdr')

		const reply = await client.next()
		expect(reply.address).toBe('/ch/1/fdr')
		expect(reply.args.map((a) => a.type).join('')).toBe('sff')
		expect(reply.args[0].value).toBe('0.0')
		expect(reply.args[1].value).toBeCloseTo(0.75, 5)
		expect(reply.args[2].value).toBe(0)
	})

	test('an int leaf replies ,sfi', async () => {
		client.send('/ch/1/mute')

		expect(await client.next()).toEqual({
			address: '/ch/1/mute',
			args: [
				{ type: 's', value: '0' },
				{ type: 'f', value: 0 },
				{ type: 'i', value: 0 },
			],
		})
	})

	test('a string leaf replies ,s', async () => {
		client.send('/ch/1/name')

		expect(await client.next()).toEqual({ address: '/ch/1/name', args: [{ type: 's', value: '' }] })
	})

	test('an enum leaf replies ,s with the item name', async () => {
		client.send('/ch/1/eq/mdl')

		expect(await client.next()).toEqual({ address: '/ch/1/eq/mdl', args: [{ type: 's', value: 'STD' }] })
	})

	test('an unknown path gets no reply', async () => {
		client.send('/ch/1/nope')

		expect(await client.quiet()).toEqual([])
	})
})

describe('set', () => {
	test('updates the value without replying to the setter', async () => {
		client.send('/ch/1/fdr', { type: 'f', value: -10 })

		expect(await client.quiet()).toEqual([])
		expect(emulator.get('/ch/1/fdr')).toMatchObject({ ascii: '-10.0', value: -10 })
	})

	test('the follow-up Get reports the new value', async () => {
		client.send('/ch/1/fdr', { type: 'f', value: -3.5 })
		client.send('/ch/1/fdr')

		const reply = await client.next()
		expect(reply.args[0]).toEqual({ type: 's', value: '-3.5' })
		expect(reply.args[2]).toEqual({ type: 'f', value: -3.5 })
	})

	test.each([
		['a float from ,s', '/ch/1/fdr', { type: 's', value: '-2' }, '-2.0'],
		['an int from ,f', '/ch/1/mute', { type: 'f', value: 1 }, '1'],
		['a string', '/ch/1/name', { type: 's', value: 'Vox' }, 'Vox'],
		['an enum by name in any case', '/ch/1/eq/mdl', { type: 's', value: 'soul' }, 'SOUL'],
		['an enum by 0-based index', '/ch/1/eq/mdl', { type: 'i', value: 2 }, 'E88'],
		['an enum by a float index', '/ch/1/eq/mdl', { type: 'f', value: 2 }, 'E88'],
	] as const)('converts %s', async (_name, path, arg, ascii) => {
		await sendApplied(emulator, client, path, arg)

		expect(emulator.get(path).ascii).toBe(ascii)
	})

	test('clamps a number into range', async () => {
		await sendApplied(emulator, client, '/ch/1/fdr', { type: 'f', value: 50 })

		expect(emulator.get('/ch/1/fdr').value).toBe(10)
	})
})

describe('message log', () => {
	test('logs every message in and out with time, direction, peer, address and args', async () => {
		client.send('/ch/1/mute')
		await client.next()

		expect(emulator.log).toEqual([
			{
				time: expect.any(Number),
				direction: 'in',
				peer: `127.0.0.1:${client.port}`,
				address: '/ch/1/mute',
				args: [],
			},
			{
				time: expect.any(Number),
				direction: 'out',
				peer: `127.0.0.1:${client.port}`,
				address: '/ch/1/mute',
				args: [
					{ type: 's', value: '0' },
					{ type: 'f', value: 0 },
					{ type: 'i', value: 0 },
				],
			},
		])
	})

	test('marks an unknown path', async () => {
		client.send('/ch/1/nope')

		expect(await emulator.waitFor({ address: '/ch/1/nope', direction: 'in' })).toMatchObject({ problem: 'unknown' })
	})

	test('marks a clamped Set', async () => {
		client.send('/ch/1/fdr', { type: 'f', value: 50 })

		expect(await emulator.waitFor({ address: '/ch/1/fdr' })).toMatchObject({ problem: 'clamped' })
	})

	test('marks an ignored Set', async () => {
		client.send('/ch/1/eq/mdl', { type: 's', value: 'NOPE' })

		expect(await emulator.waitFor({ address: '/ch/1/eq/mdl' })).toMatchObject({ problem: 'ignored' })
	})
})

describe('waitFor', () => {
	test('resolves with the next matching message when none is logged yet', async () => {
		const reply = emulator.waitFor({ address: '/*', direction: 'out' })
		client.send('/?')

		expect(await reply).toMatchObject({ direction: 'out', address: '/*', args: [{ type: 's' }] })
	})

	test('resolves with a matching message already in the log', async () => {
		client.send('/?')
		await client.next()

		const earlier = emulator.log.find((entry) => entry.direction === 'out')
		expect(await emulator.waitFor({ address: '/*', direction: 'out' })).toBe(earlier)
	})

	test('with newOnly, skips the log and waits for a later message', async () => {
		client.send('/?')
		await client.next()
		const later = emulator.waitFor({ address: '/*', direction: 'out' }, { newOnly: true })
		const before = emulator.log.length
		client.send('/?')

		expect(await later).toBe(emulator.log[before + 1])
	})

	test('rejects on timeout', async () => {
		await expect(emulator.waitFor({ address: '/never' }, { timeout: 20 })).rejects.toThrow('/never')
	})

	test('rejects when the Emulator stops', async () => {
		const pending = emulator.waitFor({ address: '/never' }, { timeout: 60_000 })
		await emulator.stop()

		await expect(pending).rejects.toThrow()
	})
})

describe('test API', () => {
	test('get gives ascii, raw and value', () => {
		expect(emulator.get('/ch/1/fdr')).toEqual({ ascii: '0.0', raw: 0.75, value: 0 })
	})

	test('get throws on an unknown path', () => {
		expect(() => emulator.get('/ch/1/nope')).toThrow('/ch/1/nope')
	})

	test('edit changes the value a client reads', async () => {
		emulator.edit('/ch/1/mute', '1')
		client.send('/ch/1/mute')

		expect((await client.next()).args[0]).toEqual({ type: 's', value: '1' })
	})

	test('edit parses ascii like the console', () => {
		emulator.edit('/ch/1/fdr', '-oo')
		emulator.edit('/ch/1/eq/mdl', 'pulsar')

		expect(emulator.get('/ch/1/fdr').value).toBe(-144)
		expect(emulator.get('/ch/1/eq/mdl').ascii).toBe('PULSAR')
	})
})
