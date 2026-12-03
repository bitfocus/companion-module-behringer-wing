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
