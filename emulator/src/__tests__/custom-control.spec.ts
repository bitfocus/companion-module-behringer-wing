import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { startEmulator, type Emulator } from '../index.ts'
import { connectClient, sendApplied, type TestClient } from './client.ts'

// Custom Control buttons in a MIDI mode, the route a surface plugin reads presses through. The only console evidence
// of a press is GitHub issue #19 (U1/1 on a Compact pushed bu/val 127, then 0); the rest follows WRP p.128-131.

const BU = '/$ctl/user/U1/1/bu'
const ENC = '/$ctl/user/1/1/enc'

let emulator: Emulator
let module: TestClient
let other: TestClient

beforeEach(async () => {
	emulator = await startEmulator()
	module = await connectClient(emulator.port)
	other = await connectClient(emulator.port)
})

afterEach(async () => {
	await module.close()
	await other.close()
	await emulator.stop()
})

/** Lets socket traffic through until the Emulator has logged `count` inbound `/*S`. */
async function subscribed(count = 1): Promise<void> {
	for (let turn = 0; turn < 1000; turn++) {
		if (emulator.log.filter((entry) => entry.direction === 'in' && entry.address === '/*S').length >= count) return
		await new Promise((resolve) => setImmediate(resolve))
	}
	throw new Error('/*S never arrived')
}

async function setMode(control: string, mode: string | number): Promise<void> {
	const arg = typeof mode === 'number' ? { type: 'i' as const, value: mode } : { type: 's' as const, value: mode }
	await sendApplied(emulator, other, `${control}/mode`, arg)
}

/** The names a node Get of `path` lists. */
async function listed(path: string): Promise<unknown[]> {
	other.send(path)
	return (await other.next()).args.map((arg) => arg.value)
}

test('MIDICCP adds ch, cc and val, and a press pushes val 127 then 0', async () => {
	await setMode(BU, 'MIDICCP')
	await sendApplied(emulator, other, `${BU}/ch`, { type: 'i', value: 16 })
	await sendApplied(emulator, other, `${BU}/cc`, { type: 'i', value: 1 })
	await sendApplied(emulator, other, `${BU}/val`, { type: 'i', value: 127 })
	module.send('/*S')
	await subscribed()

	emulator.tap(BU)

	expect(await module.quiet()).toEqual([
		{ address: `${BU}/val`, args: [{ type: 'i', value: 127 }] },
		{ address: `${BU}/val`, args: [{ type: 'i', value: 0 }] },
	])
})

describe('mode children', () => {
	test.each(['val', 'ch', 'cc'])('%s is absent while the mode is OFF: no reply, logged unknown', async (name) => {
		const path = `${BU}/${name}`
		await sendApplied(emulator, other, path)

		expect(await other.quiet()).toEqual([])
		expect(emulator.log.at(-1)).toMatchObject({ direction: 'in', address: path, problem: 'unknown' })
		expect(() => emulator.get(path)).toThrow(`Unknown path ${path}`)
		expect(() => emulator.edit(path, '5')).toThrow(`Unknown path ${path}`)
	})

	test('a Set of an absent child is unknown and stores nothing', async () => {
		await sendApplied(emulator, other, `${BU}/val`, { type: 'i', value: 99 })
		await setMode(BU, 'MIDICCP')

		expect(emulator.log.find((entry) => entry.address === `${BU}/val`)).toMatchObject({ problem: 'unknown' })
		expect(emulator.get(`${BU}/val`).value).toBe(0)
	})

	test.each([['MIDICCP'], [22]])('mode %j makes them answer from the baseline', async (mode) => {
		await setMode(BU, mode)

		other.send(`${BU}/val`)
		expect(await other.next()).toEqual({
			address: `${BU}/val`,
			args: [
				{ type: 's', value: '0' },
				{ type: 'f', value: 0 },
				{ type: 'i', value: 0 },
			],
		})
		other.send(`${BU}/ch`)
		expect((await other.next()).args[0]).toEqual({ type: 's', value: '1' })
	})

	test.each([
		['ch', 17, 16],
		['cc', -1, 0],
		['val', 200, 127],
	])('a Set of %s to %i stores %i, logged clamped', async (name, sent, stored) => {
		await setMode(BU, 'MIDICCP')
		await sendApplied(emulator, other, `${BU}/${name}`, { type: 'i', value: sent })

		expect(emulator.get(`${BU}/${name}`).value).toBe(stored)
		expect(emulator.log.at(-1)).toMatchObject({ address: `${BU}/${name}`, problem: 'clamped' })
	})

	test('a node Get and children() list the children of the current mode', async () => {
		expect(await listed(BU)).toEqual(['mode', 'name', '$fname'])
		expect(emulator.children(BU)).toEqual(['mode', 'name', '$fname'])

		await setMode(BU, 'MIDICCP')
		expect(await listed(BU)).toEqual(['mode', 'name', '$fname', 'ch', 'cc', 'val'])
		expect(emulator.children(BU)).toEqual(['mode', 'name', '$fname', 'ch', 'cc', 'val'])

		await setMode(BU, 'MIDINP')
		expect(await listed(BU)).toEqual(['mode', 'name', '$fname', 'ch', 'note', 'val'])
		expect(emulator.children(BU)).toEqual(['mode', 'name', '$fname', 'ch', 'note', 'val'])
	})

	test('encoder mode MIDICC adds ch, cc and val to enc only', async () => {
		await setMode(ENC, 10)

		expect(emulator.children(ENC)).toEqual(['mode', 'name', '$fname', 'ch', 'cc', 'val'])
		expect(emulator.children('/$ctl/user/1/1/bu')).toEqual(['mode', 'name', '$fname'])
	})

	test('a mode change sends only the mode event', async () => {
		module.send('/*S')
		await subscribed()

		emulator.edit(`${BU}/mode`, 'MIDICCP')

		expect(await module.quiet()).toEqual([{ address: `${BU}/mode`, args: [{ type: 's', value: 'MIDICCP' }] }])
	})

	test('values are kept while the mode hides them, and reset hides them again', async () => {
		await setMode(BU, 'MIDICCP')
		await sendApplied(emulator, other, `${BU}/cc`, { type: 'i', value: 1 })
		await setMode(BU, 'OFF')
		await setMode(BU, 'MIDICCP')

		expect(emulator.get(`${BU}/cc`).value).toBe(1)

		emulator.reset()
		expect(() => emulator.get(`${BU}/cc`)).toThrow('Unknown path')
	})

	test('state() round-trips a button in a MIDI mode, hidden values included', async () => {
		emulator.edit(`${BU}/mode`, 'MIDICCP')
		emulator.edit(`${BU}/ch`, '16')
		emulator.edit(`${BU}/cc`, '1')
		emulator.edit(`${BU}/val`, '127')
		emulator.edit('/$ctl/user/U2/1/bu/mode', 'MIDICCP')
		emulator.edit('/$ctl/user/U2/1/bu/cc', '7')
		emulator.edit('/$ctl/user/U2/1/bu/mode', 'OFF')

		const state = emulator.state()
		const restored = await startEmulator({ state })
		try {
			expect(state).toMatchObject({ [`${BU}/mode`]: 'MIDICCP', [`${BU}/ch`]: 16, [`${BU}/cc`]: 1, [`${BU}/val`]: 127 })
			expect(restored.get(`${BU}/val`).value).toBe(127)
			expect(restored.get(`${BU}/ch`).value).toBe(16)
			expect(() => restored.get('/$ctl/user/U2/1/bu/cc')).toThrow('Unknown path')
			restored.edit('/$ctl/user/U2/1/bu/mode', 'MIDICCP')
			expect(restored.get('/$ctl/user/U2/1/bu/cc').value).toBe(7)
		} finally {
			await restored.stop()
		}
	})

	test.each(['U4/4', 'MM/1', 'D1/2', '16/4'])('works on %s as well', (control) => {
		const node = `/$ctl/user/${control}/bu`
		emulator.edit(`${node}/mode`, 'MIDINT')

		expect(emulator.edit(`${node}/note`, '60')).toEqual({ ascii: '60' })
		expect(emulator.children(node)).toEqual(['mode', 'name', '$fname', 'ch', 'note', 'val'])
	})
})

describe('press, release and turn', () => {
	const val = (value: number): { address: string; args: { type: 'i'; value: number }[] } => ({
		address: `${BU}/val`,
		args: [{ type: 'i', value }],
	})

	beforeEach(async () => {
		module.send('/*S')
		await subscribed()
	})

	test('MIDICCP: press pushes 127 and release 0, to the holder only', async () => {
		emulator.edit(`${BU}/mode`, 'MIDICCP')
		await module.quiet()

		expect(emulator.press(BU)).toEqual({ value: 127 })
		expect(emulator.get(`${BU}/val`).value).toBe(127)
		expect(emulator.release(BU)).toEqual({ value: 0 })

		expect(await module.quiet()).toEqual([val(127), val(0)])
		expect(await other.quiet()).toEqual([])
		expect(emulator.get(`${BU}/val`).value).toBe(0)
	})

	test('MIDINP pushes like MIDICCP', async () => {
		emulator.edit(`${BU}/mode`, 'MIDINP')
		await module.quiet()

		emulator.tap(BU)

		expect(await module.quiet()).toEqual([val(127), val(0)])
	})

	test('a button in a mode that is not a MIDI mode pushes nothing', async () => {
		expect(emulator.press(BU)).toEqual({ skipped: 'mode OFF is not a MIDI mode' })
		emulator.edit(`${BU}/mode`, 'MUTE')
		await module.quiet()
		expect(emulator.tap(BU)).toEqual({ skipped: 'mode MUTE is not a MIDI mode' })

		expect(await module.quiet()).toEqual([])
	})

	test('MIDICCT: each press flips val between 127 and 0, and release pushes nothing', async () => {
		emulator.edit(`${BU}/mode`, 'MIDICCT')
		await module.quiet()

		for (let n = 0; n < 4; n++) emulator.press(BU)
		expect(emulator.release(BU)).toEqual({ skipped: 'toggle mode' })

		expect(await module.quiet()).toEqual([val(127), val(0), val(127), val(0)])
	})

	test('without a holder the value still changes, and silence sends nothing', async () => {
		emulator.edit(`${BU}/mode`, 'MIDICCP')
		await module.quiet()
		emulator.silence(true)
		emulator.press(BU)
		expect(await module.quiet()).toEqual([])
		emulator.silence(false)

		await emulator.stop()
		emulator = await startEmulator()
		emulator.edit(`${BU}/mode`, 'MIDICCP')
		emulator.press(BU)

		expect(emulator.get(`${BU}/val`).value).toBe(127)
		expect(emulator.log).toEqual([])
	})

	test.each([
		['/$ctl/user/U1/1', 'Not a Custom Control: /$ctl/user/U1/1'],
		['/$ctl/user/U1/1/bu/val', 'Not a Custom Control: /$ctl/user/U1/1/bu/val'],
		['/$ctl/user/17/1/bu', 'Not a Custom Control: /$ctl/user/17/1/bu'],
		['/ch/1', 'Not a Custom Control: /ch/1'],
		['/$ctl/user/1/1/enc', '/$ctl/user/1/1/enc is an encoder; turn it'],
	])('press on %s throws', (path, message) => {
		expect(() => emulator.press(path)).toThrow(message)
	})

	test('turn on a button throws', () => {
		expect(() => emulator.turn(BU, 1)).toThrow(`${BU} is a button; press or release it`)
	})
})

describe('turn on a full console', () => {
	beforeEach(async () => {
		await emulator.stop()
		emulator = await startEmulator({ model: 'full' })
		await module.close()
		module = await connectClient(emulator.port)
		module.send('/*S')
		await subscribed()
	})

	test('an encoder in MIDICC turns val within 0..127 and pushes only changes', async () => {
		emulator.edit(`${ENC}/mode`, 'MIDICC')
		await module.quiet()

		expect(emulator.turn(ENC, +3)).toEqual({ value: 3 })
		expect(emulator.turn(ENC, -10)).toEqual({ value: 0, problem: 'clamped' })
		expect(emulator.turn(ENC, -1)).toEqual({ skipped: 'at limit' })
		expect(await module.quiet()).toEqual([
			{ address: `${ENC}/val`, args: [{ type: 'i', value: 3 }] },
			{ address: `${ENC}/val`, args: [{ type: 'i', value: 0 }] },
		])
		emulator.edit(`${ENC}/val`, '126')
		await module.quiet()
		expect(emulator.turn(ENC, 5)).toEqual({ value: 127, problem: 'clamped' })

		expect(await module.quiet()).toEqual([{ address: `${ENC}/val`, args: [{ type: 'i', value: 127 }] }])
	})

	test('an encoder in another mode pushes nothing', () => {
		expect(emulator.turn(ENC, 1)).toEqual({ skipped: 'mode OFF is not a MIDI mode' })
	})

	test.each([0, 1.5])('turn by %d throws', (delta) => {
		expect(() => emulator.turn(ENC, delta)).toThrow('turn takes a whole number of steps other than 0')
	})
})

describe('hardware of the model', () => {
	test.each([
		['/$ctl/user/1/1/bd', 'wing-compact has no layer banks (1..16)'],
		['/$ctl/user/U1/1/bd', 'Not a Custom Control: /$ctl/user/U1/1/bd'],
	])('a Compact refuses a press on %s', (path, message) => {
		expect(() => emulator.press(path)).toThrow(message)
	})

	test('a Compact has no encoders', () => {
		expect(() => emulator.turn(ENC, 1)).toThrow('wing-compact has no layer banks (1..16)')
	})

	test.each(['full', 'rack'] as const)('%s presses layer buttons but not the Compact banks', async (model) => {
		const console = await startEmulator({ model })
		try {
			console.edit('/$ctl/user/1/1/bd/mode', 'MIDICCP')
			expect(console.press('/$ctl/user/1/1/bd')).toEqual({ value: 127 })
			expect(() => console.press(BU)).toThrow(/has no Compact banks \(U1\)$/)
		} finally {
			await console.stop()
		}
	})
})
