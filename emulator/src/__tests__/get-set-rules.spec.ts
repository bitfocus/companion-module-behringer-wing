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

describe('read-only paths', () => {
	test('a Set is answered with the current value and marked read-only', async () => {
		emulator.edit('/ch/1/$fdr', '-19')
		const logged = emulator.waitFor({ address: '/ch/1/$fdr', direction: 'in' })
		client.send('/ch/1/$fdr', { type: 'f', value: -20 })

		expect(await logged).toMatchObject({ problem: 'read-only' })
		expect(await client.next()).toEqual({ address: '/ch/1/$fdr', args: [{ type: 'f', value: -19 }] })
		expect(emulator.get('/ch/1/$fdr').value).toBe(-19)
	})

	test('a Get still answers', async () => {
		client.send('/ch/1/$mute')

		expect((await client.next()).args[0]).toEqual({ type: 's', value: '0' })
	})
})

describe('send pans', () => {
	test.each([
		'/ch/40/send/16/pan',
		'/ch/1/send/9/pan',
		'/ch/13/send/12/pan',
		'/aux/8/send/16/pan',
		'/ch/40/send/1/pan',
	])('a Set on %s changes the pan while the pan link is off', async (path) => {
		const logged = emulator.waitFor({ address: path, direction: 'in' })
		client.send(path, { type: 'f', value: 37 })

		expect(await logged).not.toHaveProperty('problem')
		expect(emulator.get(path).value).toBe(37)
	})

	test.each([
		['/ch/40/send/16', '1'],
		['/aux/8/send/MX8', '2'],
	])('a Set on the pan of %s is read-only while plink is %s', async (send, plink) => {
		emulator.edit(`${send}/plink`, plink)
		const logged = emulator.waitFor({ address: `${send}/pan`, direction: 'in' })
		client.send(`${send}/pan`, { type: 'f', value: 30 })

		expect(await logged).toMatchObject({ problem: 'read-only' })
		expect(emulator.get(`${send}/pan`).value).toBe(0)
	})
})

describe('ignored Sets', () => {
	test.each([
		['a number on a string', '/ch/1/name', { type: 'i', value: 3 }],
		['an unknown enum name', '/ch/1/eq/mdl', { type: 's', value: 'NOPE' }],
		['an int on a float', '/ch/1/fdr', { type: 'i', value: -10 }],
	] as const)('%s leaves the value alone and is marked ignored', async (_name, path, arg) => {
		const before = emulator.get(path).value
		const logged = emulator.waitFor({ address: path, direction: 'in' })
		client.send(path, arg)

		expect(await logged).toMatchObject({ problem: 'ignored' })
		expect(await client.quiet()).toEqual([])
		expect(emulator.get(path).value).toBe(before)
	})
})

describe('clamped Sets', () => {
	test.each([
		['an enum index past the end goes to the last item', '/ch/1/eq/mdl', { type: 'i', value: 99 }, 'MACH4'],
		['a negative enum index goes to the first item', '/ch/1/eq/mdl', { type: 'i', value: -1 }, 'STD'],
		['text that is not a number sets a fader to -oo', '/ch/1/fdr', { type: 's', value: 'abc' }, '-oo'],
		['a fader at -90 dB or below becomes -oo', '/ch/1/fdr', { type: 'f', value: -90 }, '-oo'],
		['a fader above the top stops at +10 dB', '/ch/1/fdr', { type: 'f', value: 50 }, '10.0'],
	] as const)('%s', async (_name, path, arg, ascii) => {
		emulator.edit('/ch/1/eq/mdl', 'soul')
		emulator.edit('/ch/1/fdr', '-10')
		client.send(path, arg)
		client.send(path)

		expect((await client.next()).args[0]).toEqual({ type: 's', value: ascii })
	})

	test('a fader just above -90 dB keeps its value', async () => {
		client.send('/ch/1/fdr', { type: 'f', value: -88 })
		client.send('/ch/1/fdr')

		expect((await client.next()).args[0]).toEqual({ type: 's', value: '-88.0' })
	})
})

describe('ascii formatting', () => {
	test.each([
		['a fader without a plus sign', '/ch/1/fdr', 0.5, '0.5'],
		['a fader at 0 dB', '/ch/1/fdr', 0, '0.0'],
		['a signed dB value with a plus sign', '/ch/1/in/set/trim', 12.5, '+12.5'],
		['a negative dB value', '/ch/1/in/set/trim', -3, '-3.0'],
		['a signed dB value at 0', '/ch/1/in/set/trim', 0, '0.0'],
		['an EQ gain rounded to 0.1', '/ch/1/peq/1g', 1.23, '+1.2'],
		['pan right with a plus sign', '/ch/1/pan', 100, '+100'],
		['pan left', '/ch/1/pan', -33, '-33'],
		['pan centre', '/ch/1/pan', 0, '0'],
		['a frequency below 1 kHz with one decimal', '/ch/1/peq/1f', 99.5, '99.5'],
		['the lowest frequency', '/ch/1/peq/1f', 20, '20.0'],
		['a frequency from 1 kHz in k notation', '/ch/1/peq/1f', 1000, '1k00'],
		['a frequency between steps', '/ch/1/peq/1f', 1234, '1k23'],
		['a frequency above 10 kHz', '/ch/1/peq/1f', 10020, '10k02'],
		['the highest frequency', '/ch/1/peq/1f', 20000, '20k00'],
		['a Q with two decimals', '/ch/1/peq/1q', 2, '2.00'],
		['the highest Q', '/ch/1/peq/1q', 10, '10.00'],
		['a Q between steps', '/ch/1/peq/1q', 0.7, '0.71'],
	] as const)('prints %s', async (_name, path, value, ascii) => {
		client.send(path, { type: 'f', value })
		client.send(path)

		expect((await client.next()).args[0]).toEqual({ type: 's', value: ascii })
	})

	test('a Set accepts the k notation', async () => {
		client.send('/ch/1/peq/1f', { type: 's', value: '1k23' })
		client.send('/ch/1/peq/1f')

		expect((await client.next()).args[0]).toEqual({ type: 's', value: '1k23' })
	})
})

describe('steps', () => {
	test.each([
		['a linear value to the nearest 0.01', '/$ctl/$globals/mousespd', 0.537, 0.54, '0.54'],
		['a linear value to the nearest 5', '/ch/1/wid', 12, 10, '10'],
		['a linear value to the nearest 1', '/ch/1/pan', 12.4, 12, '+12'],
		['a dB value to the nearest 0.1', '/ch/1/peq/1g', 3.14, 3.1, '+3.1'],
	] as const)('snaps %s and prints the shortest decimal at that step', async (_name, path, sent, value, ascii) => {
		client.send(path, { type: 'f', value: sent })
		client.send(path)

		const reply = await client.next()
		expect(reply.args[0]).toEqual({ type: 's', value: ascii })
		expect(reply.args[2].value).toBeCloseTo(value, 5)
	})

	test('a whole step prints without decimals', async () => {
		client.send('/$ctl/$globals/mousespd', { type: 'f', value: 1 })
		client.send('/$ctl/$globals/mousespd')

		expect((await client.next()).args[0]).toEqual({ type: 's', value: '1' })
	})

	test('a log value snaps to a nearby step and prints at that step', async () => {
		await sendApplied(emulator, client, '/ch/1/peq/1f', { type: 'f', value: 1003 })
		const { ascii, value } = emulator.get('/ch/1/peq/1f')

		expect(ascii).toMatch(/^1k\d\d$/)
		expect(value).not.toBe(1003)
		expect(Math.abs(Number(value) - 1003)).toBeLessThan(1003 * 0.008)

		await sendApplied(emulator, client, '/ch/1/peq/1f', { type: 's', value: ascii })
		expect(emulator.get('/ch/1/peq/1f').value).toBe(value)
	})

	test('a small log value keeps the decimals its step needs', async () => {
		await sendApplied(emulator, client, '/ch/1/peq/1q', { type: 'f', value: 1.234 })

		expect(emulator.get('/ch/1/peq/1q').ascii).toMatch(/^1\.2\d$/)
	})

	test('snapping alone is not a problem', async () => {
		const logged = emulator.waitFor({ address: '/ch/1/pan', direction: 'in' })
		client.send('/ch/1/pan', { type: 'f', value: 12.4 })

		expect((await logged).problem).toBeUndefined()
	})
})

describe('off-by-one ints', () => {
	test.each(['/$ctl/$stat/selidx', '/$ctl/$stat/chsetuptab'])(
		'%s shows the Set value and reads the int one lower',
		async (path) => {
			client.send(path)
			expect((await client.next()).args).toEqual([
				{ type: 's', value: '1' },
				{ type: 'f', value: 0 },
				{ type: 'i', value: 0 },
			])

			client.send(path, { type: 'i', value: 3 })
			client.send(path)
			const reply = await client.next()
			expect(reply.args[0]).toEqual({ type: 's', value: '3' })
			expect(reply.args[2]).toEqual({ type: 'i', value: 2 })
		},
	)

	test('a set of 0 is below the set range and is clamped', async () => {
		const logged = emulator.waitFor({ address: '/$ctl/$stat/selidx', direction: 'in' })
		client.send('/$ctl/$stat/selidx', { type: 'i', value: 0 })

		expect(await logged).toMatchObject({ problem: 'clamped' })
		expect(emulator.get('/$ctl/$stat/selidx').ascii).toBe('1')
	})

	test('the change event reports the int', async () => {
		await sendApplied(emulator, client, '/*S')

		emulator.edit('/$ctl/$stat/selidx', '10')

		expect(await client.next()).toEqual({ address: '/$ctl/$stat/selidx', args: [{ type: 'i', value: 9 }] })
	})

	test.each([
		['sends on fader shows one less than its int', '/$ctl/$stat/sof', 0, '-1'],
		['sends on fader for the first strip', '/$ctl/$stat/sof', 1, '0'],
	] as const)('%s', async (_name, path, int, ascii) => {
		client.send(path, { type: 'i', value: int })
		client.send(path)

		const reply = await client.next()
		expect(reply.args[0]).toEqual({ type: 's', value: ascii })
		expect(reply.args[2]).toEqual({ type: 'i', value: int })
	})

	test.each([
		['/ch/1/col', 9],
		['/ch/1/col', 1],
		['/io/in/LCL/5/col', 12],
	] as const)('a Set of %s to colour %i reads back as that colour with an int one lower', async (path, colour) => {
		client.send(path, { type: 'i', value: colour })
		client.send(path)

		const reply = await client.next()
		expect(reply.args[0]).toEqual({ type: 's', value: String(colour) })
		expect(reply.args[2]).toEqual({ type: 'i', value: colour - 1 })
	})

	test('an edit takes the shown value', () => {
		emulator.edit('/ch/1/col', '5')

		expect(emulator.get('/ch/1/col')).toMatchObject({ ascii: '5', value: 5 })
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

	test('a plain Get of another node answers with its child names', async () => {
		client.send('/ch/1/eq')

		const reply = await client.next()
		expect(reply.address).toBe('/ch/1/eq')
		expect(reply.args.slice(0, 3)).toEqual(['on', 'mdl', 'mix'].map((value) => ({ type: 's', value })))
	})

	test.each([
		['a ? query', [{ type: 's', value: '?' }]],
		['a Set', [{ type: 'i', value: 1 }]],
	] as const)('%s on another node gets no reply and is marked', async (_name, args) => {
		const logged = emulator.waitFor({ address: '/ch/1', direction: 'in' })
		client.send('/ch/1', ...args)

		expect(await logged).toMatchObject({ problem: 'node-unanswered' })
		expect(await client.quiet()).toEqual([])
	})

	test(',s * dumps the settable leaves of a flat node as one name=value string', async () => {
		emulator.edit('/ch/1/eq/on', '1')
		emulator.edit('/ch/1/eq/mdl', 'SOUL')
		client.send('/ch/1/eq', { type: 's', value: '*' })

		// "WING Remote Protocols" V3.0.5-1 p. 22: the dump leaves out read-only and $ values and ends in a comma
		expect(await client.next()).toEqual({
			address: '/ch/1/eq',
			args: [{ type: 's', value: 'on=1,mdl=SOUL,mix=0,' }],
		})
	})

	test('a name=value string sets several leaves of a node and answers OK on the address with a *', async () => {
		client.send('/ch/2/eq', { type: 's', value: 'on=1,mdl=SOUL,mix=50,' })

		expect(await client.next()).toEqual({ address: '/ch/2/eq*', args: [{ type: 's', value: 'OK' }] })
		expect(emulator.get('/ch/2/eq/on').value).toBe(1)
		expect(emulator.get('/ch/2/eq/mdl').value).toBe('SOUL')
		expect(emulator.get('/ch/2/eq/mix').value).toBe(50)
	})

	test('a dump pasted onto another node gives it the same values', async () => {
		emulator.edit('/ch/1/dyn/on', '1')
		emulator.edit('/ch/1/dyn/mdl', 'B160')
		emulator.edit('/ch/1/dyn/gain', '6')
		client.send('/ch/1/dyn', { type: 's', value: '*' })
		const [dump] = (await client.next()).args

		client.send('/ch/3/dyn', dump)

		expect(await client.next()).toMatchObject({ address: '/ch/3/dyn*', args: [{ value: 'OK' }] })
		for (const leaf of ['on', 'mdl', 'mix', 'gain']) {
			expect(emulator.get(`/ch/3/dyn/${leaf}`)).toEqual(emulator.get(`/ch/1/dyn/${leaf}`))
		}
	})

	test('a dump steps into child nodes with name. and back out with a leading .', async () => {
		client.send('/ch/1/in', { type: 's', value: '*' })

		const text = String((await client.next()).args[0].value)
		expect(text).toMatch(/^set\.srcauto=0,altsrc=0,/)
		expect(text).toContain(',.conn.grp=')
	})

	test('a nested dump pasted onto another node sets the leaves of its child nodes', async () => {
		emulator.edit('/ch/1/in/set/inv', '1')
		emulator.edit('/ch/1/in/conn/in', '7')
		client.send('/ch/1/in', { type: 's', value: '*' })
		const [dump] = (await client.next()).args

		client.send('/ch/2/in', dump)

		expect(await client.next()).toMatchObject({ args: [{ value: 'OK' }] })
		expect(emulator.get('/ch/2/in/set/inv').value).toBe(1)
		expect(emulator.get('/ch/2/in/conn/in').value).toBe(7)
	})

	test.each([
		['a name the node lacks', 'on=1,nope=3', 'NODE NOT FOUND'],
		['a value the leaf refuses', 'mdl=NOPE', 'VALUE ERROR'],
		['an entry without =', 'on', 'INCOMPLETE DATA'],
		['a step above the node', '.fdr=0', 'STACK EMPTY'],
	])('%s answers the error on the address with a *', async (_name, text, error) => {
		client.send('/ch/2/eq', { type: 's', value: text })

		expect(await client.next()).toEqual({ address: '/ch/2/eq*', args: [{ type: 's', value: error }] })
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
		await sendApplied(emulator, client, '/ch/1/mute', { type: 'i', value: -1 })
		expect(emulator.get('/ch/1/mute').value).toBe(1)

		await sendApplied(emulator, client, '/ch/1/mute', { type: 'i', value: -1 })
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

describe('ranges written high to low', () => {
	const dims = [
		'/cfg/mon/1/dim',
		'/cfg/mon/2/dim',
		'/cfg/mon/1/pfldim',
		'/cfg/mon/2/pfldim',
		'/cfg/talk/A/mondim',
		'/cfg/talk/B/mondim',
		'/cfg/talk/A/busdim',
		'/cfg/talk/B/busdim',
	]

	test.each(dims)('%s stores a value inside the range', async (path) => {
		const logged = emulator.waitFor({ address: path, direction: 'in' })
		client.send(path, { type: 'f', value: 21 })

		expect((await logged).problem).toBeUndefined()
		expect(emulator.get(path)).toMatchObject({ value: 21, ascii: '21.0' })
	})

	test.each([
		['above the higher bound', 50, 40],
		['below the lower bound', -5, 0],
	] as const)('a value %s is clamped to it', async (_name, sent, stored) => {
		const logged = emulator.waitFor({ address: '/cfg/mon/1/pfldim', direction: 'in' })
		client.send('/cfg/mon/1/pfldim', { type: 'f', value: sent })

		expect(await logged).toMatchObject({ problem: 'clamped' })
		expect(emulator.get('/cfg/mon/1/pfldim').value).toBe(stored)
	})

	test('a value snaps to the nearest step', async () => {
		await sendApplied(emulator, client, '/cfg/talk/A/mondim', { type: 'f', value: 12.4 })

		expect(emulator.get('/cfg/talk/A/mondim')).toMatchObject({ value: 12, ascii: '12.0' })
	})

	test.each([
		[40, 0],
		[10, 0.75],
		[0, 1],
	])('raw runs from the written min to the written max: %d dB is %d', async (value, raw) => {
		client.send('/cfg/mon/1/dim', { type: 'f', value })
		client.send('/cfg/mon/1/dim')

		const reply = await client.next()
		expect(reply.args[1]?.value).toBeCloseTo(raw, 5)
		expect(reply.args[2]?.value).toBe(value)
	})
})
