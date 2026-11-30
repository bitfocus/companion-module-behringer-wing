import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { startEmulator, type Emulator } from '../index.ts'
import { connectClient, type TestClient } from './client.ts'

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

describe('read-only paths', () => {
	test('a Set is dropped without a reply and marked read-only', async () => {
		const logged = emulator.waitFor({ address: '/ch/1/$mute', direction: 'in' })
		client.send('/ch/1/$mute', { type: 'i', value: 1 })

		expect(await logged).toMatchObject({ problem: 'read-only' })
		expect(await client.quiet()).toEqual([])
		expect(emulator.get('/ch/1/$mute').value).toBe(0)
	})

	test('a Get still answers', async () => {
		client.send('/ch/1/$mute')

		expect((await client.next()).args[0]).toEqual({ type: 's', value: '0' })
	})
})

describe('ignored Sets', () => {
	test.each([
		['a number on a string', '/ch/1/name', { type: 'i', value: 3 }],
		['text that is not a number on an int', '/ch/1/mute', { type: 's', value: 'on' }],
		['text that is not a number on a float', '/ch/1/pan', { type: 's', value: 'left' }],
		['an unknown enum name', '/ch/1/eq/mdl', { type: 's', value: 'NOPE' }],
		['an enum index past the end', '/ch/1/eq/mdl', { type: 'i', value: 99 }],
	] as const)('%s leaves the value alone and is marked ignored', async (_name, path, arg) => {
		const before = emulator.get(path).value
		const logged = emulator.waitFor({ address: path, direction: 'in' })
		client.send(path, arg)

		expect(await logged).toMatchObject({ problem: 'ignored' })
		expect(await client.quiet()).toEqual([])
		expect(emulator.get(path).value).toBe(before)
	})
})

describe('steps', () => {
	test.each([
		['a linear value to the nearest 0.01', '/$ctl/$globals/mousespd', 0.537, 0.54, '0.54'],
		['a linear value to the nearest 5', '/ch/1/wid', 12, 10, '10'],
		['a linear value to the nearest 1', '/ch/1/pan', 12.4, 12, '12'],
		['a dB value to the nearest 0.1', '/ch/1/peq/1g', 3.14, 3.1, '3.1'],
	] as const)('snaps %s and prints the shortest decimal at that step', async (_name, path, sent, value, ascii) => {
		client.send(path, { type: 'f', value: sent })
		client.send(path)

		const reply = await client.next()
		expect(reply.args[0]).toEqual({ type: 's', value: ascii })
		expect(reply.args[2].value).toBeCloseTo(value, 5)
	})

	test('a whole step prints without decimals', async () => {
		client.send('/$ctl/$globals/mousespd', { type: 'i', value: 1 })
		client.send('/$ctl/$globals/mousespd')

		expect((await client.next()).args[0]).toEqual({ type: 's', value: '1' })
	})

	test('a log value snaps to a nearby step and prints at that step', async () => {
		client.send('/ch/1/peq/1f', { type: 'f', value: 1003 })
		await client.quiet(50)
		const { ascii, value } = emulator.get('/ch/1/peq/1f')

		expect(ascii).toMatch(/^\d+$/)
		expect(value).not.toBe(1003)
		expect(Math.abs(Number(value) - 1003)).toBeLessThan(1003 * 0.008)

		client.send('/ch/1/peq/1f', { type: 's', value: ascii })
		await client.quiet(50)
		expect(emulator.get('/ch/1/peq/1f').value).toBe(value)
	})

	test('a small log value keeps the decimals its step needs', async () => {
		client.send('/ch/1/peq/1q', { type: 'f', value: 1.234 })
		await client.quiet(50)

		expect(emulator.get('/ch/1/peq/1q').ascii).toMatch(/^1\.2\d$/)
	})

	test('snapping alone is not a problem', async () => {
		const logged = emulator.waitFor({ address: '/ch/1/pan', direction: 'in' })
		client.send('/ch/1/pan', { type: 'f', value: 12.4 })

		expect((await logged).problem).toBeUndefined()
	})
})

describe('off-by-one ints', () => {
	test.each(['/$ctl/$stat/selidx', '/$ctl/$stat/chsetuptab'])('%s reads from 0 and sets from 1', async (path) => {
		client.send(path)
		expect((await client.next()).args).toEqual([
			{ type: 's', value: '0' },
			{ type: 'f', value: 0 },
			{ type: 'i', value: 0 },
		])

		client.send(path, { type: 'i', value: 3 })
		client.send(path)
		const reply = await client.next()
		expect(reply.args[0]).toEqual({ type: 's', value: '2' })
		expect(reply.args[2]).toEqual({ type: 'i', value: 2 })
	})

	test('a set of 0 is below the set range and is clamped', async () => {
		const logged = emulator.waitFor({ address: '/$ctl/$stat/selidx', direction: 'in' })
		client.send('/$ctl/$stat/selidx', { type: 'i', value: 0 })

		expect(await logged).toMatchObject({ problem: 'clamped' })
		expect(emulator.get('/$ctl/$stat/selidx').ascii).toBe('0')
	})

	test('the change event reports the read form', async () => {
		const setter = await connectClient(emulator.port)
		client.send('/*S')
		await client.quiet(50)

		setter.send('/$ctl/$stat/selidx', { type: 'i', value: 10 })

		expect(await client.next()).toEqual({ address: '/$ctl/$stat/selidx', args: [{ type: 'i', value: 9 }] })
		await setter.close()
	})
})

describe('node queries', () => {
	const SCENES = /\$scenes\s+list\s+\[([^\]]+)\]/

	test('/$ctl/lib ,s ? answers ,s with a $scenes list the module can parse', async () => {
		await emulator.stop()
		emulator = await startEmulator({ state: { '/$ctl/lib/$scenes': 'Intro, Verse, Chorus' } })
		await client.close()
		client = await connectClient(emulator.port)

		client.send('/$ctl/lib', { type: 's', value: '?' })

		const reply = await client.next()
		expect(reply.address).toBe('/$ctl/lib')
		expect(reply.args).toHaveLength(1)
		expect(reply.args[0].type).toBe('s')
		expect(String(reply.args[0].value).match(SCENES)?.[1]).toBe('Intro, Verse, Chorus')
	})

	test('a plain Get of /$ctl/lib answers with its child names', async () => {
		client.send('/$ctl/lib')

		expect(await client.next()).toEqual({
			address: '/$ctl/lib',
			args: ['$scenes', '$actidx', '$active', '$actshow', '$action', '$actionidx'].map((value) => ({
				type: 's',
				value,
			})),
		})
	})

	test.each([
		['a Get', []],
		['a ? query', [{ type: 's', value: '?' }]],
		['a Set', [{ type: 'i', value: 1 }]],
	] as const)('%s on another node gets no reply and is marked', async (_name, args) => {
		const logged = emulator.waitFor({ address: '/ch/1', direction: 'in' })
		client.send('/ch/1', ...args)

		expect(await logged).toMatchObject({ problem: 'node-unanswered' })
		expect(await client.quiet()).toEqual([])
	})

	test('a Set on /$ctl/lib gets no reply and is marked', async () => {
		const logged = emulator.waitFor({ address: '/$ctl/lib', direction: 'in' })
		client.send('/$ctl/lib', { type: 'i', value: 1 })

		expect(await logged).toMatchObject({ problem: 'node-unanswered' })
		expect(await client.quiet()).toEqual([])
	})
})

describe('toggle', () => {
	test(',i -1 flips an int that accepts only 0 or 1', async () => {
		client.send('/ch/1/mute', { type: 'i', value: -1 })
		await client.quiet(50)
		expect(emulator.get('/ch/1/mute').value).toBe(1)

		client.send('/ch/1/mute', { type: 'i', value: -1 })
		await client.quiet(50)
		expect(emulator.get('/ch/1/mute').value).toBe(0)
	})

	test(',f -1 is an ordinary value and is clamped', async () => {
		emulator.edit('/ch/1/mute', '1')
		const logged = emulator.waitFor({ address: '/ch/1/mute', direction: 'in' })
		client.send('/ch/1/mute', { type: 'f', value: -1 })

		expect(await logged).toMatchObject({ problem: 'clamped' })
		expect(emulator.get('/ch/1/mute').value).toBe(0)
	})

	test(',i -1 on a wider int is an ordinary value and is clamped', async () => {
		emulator.edit('/$ctl/$stat/pageidx', '5')
		const logged = emulator.waitFor({ address: '/$ctl/$stat/pageidx', direction: 'in' })
		client.send('/$ctl/$stat/pageidx', { type: 'i', value: -1 })

		expect(await logged).toMatchObject({ problem: 'clamped' })
		expect(emulator.get('/$ctl/$stat/pageidx').value).toBe(0)
	})
})
