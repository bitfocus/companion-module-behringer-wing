import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CompanionVariableDefinitions, CompanionVariableValues } from '@companion-module/base'
import { VariableHandler } from '../variable-handler.js'
import { getDeskModel } from '../../models/index.js'
import { oscMsg } from './helpers.js'
import { readFileSync } from 'node:fs'
import { getAllVariables } from '../../variables/index.js'

const SCHEMA_FILE = new URL('../../../schema/wing-definitions.jsonl', import.meta.url)

interface SchemaEntry {
	path: string
	type: string
	min?: number
	items?: (string | number)[]
}

/** A change event for a console parameter, with an argument of the parameter's native type */
function eventFor({ path, type, min, items }: SchemaEntry): ReturnType<typeof oscMsg> {
	if (type === 'integer') return oscMsg(path, min ?? 0)
	if (type === 'enum' || type === 'string') return oscMsg(path, String(items?.[0] ?? 'x'))
	return { address: path, args: [{ type: 'f', value: min ?? 0 }] }
}

describe('VariableHandler', () => {
	let handler: VariableHandler
	let updates: CompanionVariableValues[]

	const receive = (...msgs: ReturnType<typeof oscMsg>[]) => handler.processMessage(new Set(msgs))

	function create(updateRate?: number): void {
		handler = new VariableHandler(getDeskModel(), updateRate)
		updates = []
		handler.on('update-variables', (values: CompanionVariableValues) => updates.push(values))
	}

	/** Variable values from a single message, after the update interval */
	async function valuesFor(...msgs: ReturnType<typeof oscMsg>[]): Promise<CompanionVariableValues> {
		receive(...msgs)
		await vi.advanceTimersByTimeAsync(100)
		expect(updates).toHaveLength(1)
		return updates[0]
	}

	beforeEach(() => {
		vi.useFakeTimers({ now: new Date('2026-01-01T12:00:00Z') })
		create(100)
	})

	afterEach(() => {
		vi.clearAllTimers()
		vi.useRealTimers()
	})

	describe('update timing', () => {
		it('waits one second by default before updating', async () => {
			create()
			receive(oscMsg('/ch/1/fdr', -10))
			await vi.advanceTimersByTimeAsync(999)
			expect(updates).toHaveLength(0)

			await vi.advanceTimersByTimeAsync(1)
			expect(updates).toHaveLength(1)
		})

		it('batches all messages of the interval into one update, latest value winning', async () => {
			receive(oscMsg('/ch/1/fdr', -10))
			await vi.advanceTimersByTimeAsync(50)
			receive(oscMsg('/ch/2/mute', 1), oscMsg('/ch/1/fdr', -12))
			await vi.advanceTimersByTimeAsync(100)

			expect(updates).toHaveLength(1)
			expect(updates[0]).toMatchObject({ ch1_level: -12, ch2_mute: 1 })
		})

		it('emits nothing for an interval without messages', async () => {
			receive(oscMsg('/ch/1/fdr', -10))
			await vi.advanceTimersByTimeAsync(100)
			await vi.advanceTimersByTimeAsync(1000)
			expect(updates).toHaveLength(1)
		})

		it('neither updates nor sends for messages still pending when it is destroyed', async () => {
			const sent: string[] = []
			handler.on('send', (cmd: string) => sent.push(cmd))
			receive(oscMsg('/ch/1/fdr', -10), oscMsg('/ch/2/name', 'Kick'))

			handler.destroy()
			await vi.advanceTimersByTimeAsync(1000)

			expect(updates).toHaveLength(0)
			expect(sent).toHaveLength(0)
		})

		it('updates at least once per interval during continuous traffic', async () => {
			for (let t = 0; t < 1000; t += 50) {
				receive(oscMsg('/rec/$time', t))
				await vi.advanceTimersByTimeAsync(50)
			}
			expect(updates.length).toBeGreaterThanOrEqual(5)
		})

		it('updates with a rate above the probe interval while probe replies keep arriving', async () => {
			create(5000)
			receive(oscMsg('/ch/1/fdr', -10))
			for (let t = 0; t < 6000; t += 2000) {
				await vi.advanceTimersByTimeAsync(2000)
				receive(oscMsg('/*', 'WING,192.168.1.10,PGM,ngc-full,1,3.0.5'))
			}
			expect(updates).toHaveLength(1)
			expect(updates[0]).toMatchObject({ ch1_level: -10 })
		})

		it('sends nothing after destroy while traffic was holding an update back', async () => {
			for (let t = 0; t < 80; t += 20) {
				receive(oscMsg('/ch/1/fdr', -t))
				await vi.advanceTimersByTimeAsync(20)
			}
			handler.destroy()
			await vi.advanceTimersByTimeAsync(1000)
			expect(updates).toHaveLength(0)
		})
	})

	it('leaves the status variables alone for liveness probe replies', async () => {
		const probeReply = oscMsg('/*', 'WING,192.168.1.10,PGM,ngc-full,1,3.0.5')
		const values = await valuesFor(oscMsg('/ch/3/$name', 'Vox'), probeReply)
		expect(values).toMatchObject({ last_msg_path: '/ch/3/$name', last_msg_value: 'Vox', desk_name: 'PGM' })

		receive(probeReply)
		await vi.advanceTimersByTimeAsync(100)
		expect(updates[1]).toEqual({ desk_ip: '192.168.1.10', desk_name: 'PGM' })
	})

	it('reports the last received message in the status variables', async () => {
		const values = await valuesFor(oscMsg('/ch/1/mute', 1), oscMsg('/ch/3/$name', 'Vox'))
		expect(values).toMatchObject({
			last_msg_received_timestamp: new Date('2026-01-01T12:00:00.100Z').getTime(),
			last_msg_path: '/ch/3/$name',
			last_msg_value: 'Vox',
		})
	})

	describe('strip variables', () => {
		it('rounds fader levels to 0.1 dB and shows -oo below -140 dB', async () => {
			const values = await valuesFor(oscMsg('/ch/1/fdr', -3.456), oscMsg('/bus/2/fdr', -144))
			expect(values).toMatchObject({ ch1_level: -3.5, bus2_level: '-oo' })
		})

		// #274: with Main Link, main 2's DCA-affected level differs from its fader by main 1's level
		it('keeps the fader position and the effective level in separate variables', async () => {
			const values = await valuesFor(oscMsg('/main/2/fdr', 3), oscMsg('/main/2/$fdr', -7.456))
			expect(values).toMatchObject({ main2_level: 3, main2_effective_level: -7.5 })
		})

		it('shows -oo for an effective level below -140 dB', async () => {
			expect(await valuesFor(oscMsg('/ch/1/$fdr', -144))).toMatchObject({ ch1_effective_level: '-oo' })
		})

		it('names send levels after their destination', async () => {
			const values = await valuesFor(oscMsg('/ch/1/send/3/lvl', -6), oscMsg('/ch/1/send/MX2/lvl', -9))
			expect(values).toMatchObject({ ch1_bus3_level: -6, ch1_mtx2_level: -9 })
		})

		it('inverts send on switches into mute values', async () => {
			const values = await valuesFor(oscMsg('/ch/1/send/3/on', 1), oscMsg('/aux/2/send/MX1/on', 0))
			expect(values).toMatchObject({ ch1_bus3_mute: 0, aux2_mtx1_mute: 1 })
		})

		it('reports send pan link and pre always on as the console value', async () => {
			const values = await valuesFor(
				oscMsg('/ch/1/send/3/plink', 2),
				oscMsg('/aux/2/send/MX1/plink', 0),
				oscMsg('/ch/5/send/MX8/pon', 1),
			)
			expect(values).toMatchObject({ ch1_bus3_pan_link: 2, aux2_mtx1_pan_link: 0, ch5_mtx8_pre_always_on: 1 })
		})

		it('reports phantom power as 1 when on and 0 when off', async () => {
			const values = await valuesFor(oscMsg('/ch/40/in/set/$vph', 1), oscMsg('/aux/3/in/set/$vph', 0))
			expect(values).toMatchObject({ ch40_phantom: 1, aux3_phantom: 0 })
		})

		it('maps names, gain, pan and colour', async () => {
			const values = await valuesFor(
				oscMsg('/ch/4/$name', 'Snare'),
				oscMsg('/ch/4/in/set/$g', 12.34),
				oscMsg('/ch/4/pan', -33.6),
				oscMsg('/ch/4/$col', 3),
			)
			expect(values).toMatchObject({ ch4_name: 'Snare', ch4_gain: 12.3, ch4_pan: -34, ch4_color: 4 })
		})
	})

	// A strip without its own name shows its input source's name, which only the console's $name reports
	describe('shown names', () => {
		let sent: string[]

		beforeEach(() => {
			sent = []
			handler.on('send', (cmd: string) => sent.push(cmd))
		})

		it.each(['/ch/2', '/aux/3', '/mtx/4', '/main/1'])(
			'an empty %s/name does not blank the shown name',
			async (node) => {
				receive(oscMsg(`${node}/$name`, 'AG CLAUDE'))
				await vi.advanceTimersByTimeAsync(100)
				receive(oscMsg(`${node}/name`, ''))
				await vi.advanceTimersByTimeAsync(100)

				const variable = `${node.slice(1).replace('/', '')}_name`
				expect(Object.assign({}, ...updates)).toMatchObject({ [variable]: 'AG CLAUDE' })
			},
		)

		it('asks for the shown name when the strip name arrives', async () => {
			receive(oscMsg('/ch/2/name', 'Vox'))
			await vi.advanceTimersByTimeAsync(100)

			expect(sent).toEqual(['/ch/2/$name'])
		})

		it.each(['/bus/1', '/dca/2', '/mgrp/3'])('%s has no shown name and keeps using its name', async (node) => {
			const values = await valuesFor(oscMsg(`${node}/name`, 'Drums'))

			expect(values).toMatchObject({ [`${node.slice(1).replace('/', '')}_name`]: 'Drums' })
			expect(sent).toEqual([])
		})
	})

	// Like the name, a strip linked to an input source shows the source's colour, which only $col reports
	describe('shown colours', () => {
		let sent: string[]

		beforeEach(() => {
			sent = []
			handler.on('send', (cmd: string) => sent.push(cmd))
		})

		it.each(['/ch/2', '/aux/3', '/mtx/4', '/main/1'])(
			'%s/col asks for the shown colour instead of overwriting it',
			async (node) => {
				receive(oscMsg(`${node}/$col`, 7))
				await vi.advanceTimersByTimeAsync(100)
				receive(oscMsg(`${node}/col`, 1))
				await vi.advanceTimersByTimeAsync(100)

				const variable = `${node.slice(1).replace('/', '')}_color`
				expect(Object.assign({}, ...updates)).toMatchObject({ [variable]: 8 })
				expect(sent).toEqual([`${node}/$col`])
			},
		)

		it.each(['/bus/1', '/dca/2'])('%s has no shown colour and keeps using its colour', async (node) => {
			const values = await valuesFor(oscMsg(`${node}/col`, 5))

			expect(values).toMatchObject({ [`${node.slice(1).replace('/', '')}_color`]: 6 })
			expect(sent).toEqual([])
		})
	})

	// A Get reply carries the console's text, a normalised float and the native value; an event carries only the native value
	describe('numeric variables from Get replies and events', () => {
		const reply = (address: string, ascii: string, value: number, type: 'f' | 'i' = 'i') => ({
			address,
			args: [
				{ type: 's' as const, value: ascii },
				{ type: 'f' as const, value: 0.5 },
				{ type, value },
			],
		})

		it.each([
			['ch1_mute', reply('/ch/1/mute', '1', 1), 1],
			['ch1_bus2_mute', reply('/ch/1/send/2/on', '1', 1), 0],
			['ch1_phantom', reply('/ch/1/in/set/$vph', '1', 1), 1],
			['ch1_level', reply('/ch/1/fdr', '-3.5', -3.5, 'f'), -3.5],
			['ch1_level', reply('/ch/1/fdr', '-oo', -144, 'f'), '-oo'],
			['ch1_gain', reply('/ch/1/in/set/$g', '12.5', 12.5, 'f'), 12.5],
			['ch1_pan', reply('/ch/1/pan', '-34', -34, 'f'), -34],
			['bus1_color', reply('/bus/1/col', '3', 2), 3],
			['talkback_a_bus1_assign', reply('/cfg/talk/A/B1', '1', 1), 1],
			['gpio1', reply('/$ctl/gpio/1/$state', '1', 1), 1],
			['usb_play_repeat', reply('/play/repeat', '1', 1), 1],
			['wlive_1_sdsize', reply('/cards/wlive/1/$stat/sdsize', '32', 32), 32],
			['wlive_1_marker_total', reply('/cards/wlive/1/$stat/markers', '4', 4), 4],
			['sel_index', reply('/$ctl/$stat/selidx', '10', 9), 10],
			['sof_mode_index', reply('/$ctl/$stat/sof', '-1', 0), -1],
		])('%s is a number from a Get reply', async (id, msg, expected) => {
			expect((await valuesFor(msg))[id]).toBe(expected)
		})

		it('reads a time from the native seconds of a Get reply', async () => {
			expect(await valuesFor(reply('/rec/$time', '1:02:05', 3725, 'f'))).toMatchObject({
				usb_record_time_ss: '3725',
			})
		})

		// The console's colour int counts from 0, its text and the Set Scribble Light Color numbering from 1
		it('numbers a colour from an event like the console shows it', async () => {
			expect(await valuesFor(oscMsg('/bus/1/col', 2))).toMatchObject({ bus1_color: 3 })
		})

		it('keeps names as text even when they look like numbers', async () => {
			expect(await valuesFor(oscMsg('/ch/1/$name', '12'))).toMatchObject({ ch1_name: '12' })
		})
	})

	describe('transport and control variables', () => {
		it('formats the USB recorder time', async () => {
			const values = await valuesFor(oscMsg('/rec/$time', 3725))
			expect(values).toMatchObject({
				usb_record_time_ss: '3725',
				usb_record_time_mm_ss: '062:05',
				usb_record_time_hh_mm_ss: '01:02:05',
			})
		})

		it('formats the WING Live position from milliseconds and normalises PPAUSE', async () => {
			const values = await valuesFor(
				oscMsg('/cards/wlive/1/$stat/etime', 61500),
				oscMsg('/cards/wlive/1/$stat/state', 'PPAUSE'),
			)
			expect(values).toMatchObject({
				wlive_1_pos_ss: '61',
				wlive_1_pos_mm_ss: '001:01',
				wlive_1_pos_hh_mm_ss: '00:01:01',
				wlive_1_state: 'PAUSE',
			})
		})

		it('derives the show name and scene numbers from the library', async () => {
			const values = await valuesFor(
				oscMsg('/$ctl/lib/$actshow', 'shows/Summer Tour.show'),
				oscMsg('/$ctl/lib/$actidx', 4),
			)
			expect(values).toMatchObject({
				active_show_path: 'shows/Summer Tour.show',
				active_show_name: 'Summer Tour',
				previous_scene_number: 3,
				active_scene_number: 4,
				next_scene_number: 5,
			})
		})

		it('shifts integer strip indexes to the string-based numbering', async () => {
			const values = await valuesFor(oscMsg('/$ctl/$stat/selidx', 0), oscMsg('/$ctl/$stat/sof', 0))
			expect(values).toMatchObject({ sel_index: 1, sof_mode_index: -1 })
		})

		// Events carry the int, which is one below the 1..76 strip index for selidx and one above it for sof
		it.each([
			[0, '/ch/1'],
			[32, '/ch/33'],
			[39, '/ch/40'],
			[47, '/aux/8'],
			[63, '/bus/16'],
			[67, '/main/4'],
			[75, '/mtx/8'],
		])('names the strip of selidx event %i as %s', async (value, sel) => {
			expect(await valuesFor(oscMsg('/$ctl/$stat/selidx', value))).toMatchObject({ sel_string: sel })
		})

		it.each([
			[0, 'current'],
			[1, 'off'],
			[2, '/ch/1'],
			[41, '/ch/40'],
			[49, '/aux/8'],
			[77, '/mtx/8'],
		])('names the strip of sof event %i as %s', async (value, sel) => {
			expect(await valuesFor(oscMsg('/$ctl/$stat/sof', value))).toMatchObject({ sof_mode_string: sel })
		})

		it('reports the main/alt switch', async () => {
			expect(await valuesFor(oscMsg('/io/altsw', 1))).toMatchObject({ main_alt_status: 'Alt' })
		})
	})

	describe('desk identity', () => {
		const identity = 'WING,192.168.1.10,WING-Compact-1,wing-compact,01001EU0603AEV,3.1.1-0-g054c7f4b:release'

		it('takes the IP and name from the console identity reply', async () => {
			expect(await valuesFor(oscMsg('/*', identity))).toMatchObject({
				desk_ip: '192.168.1.10',
				desk_name: 'WING-Compact-1',
			})
		})

		it('also accepts the identity reply on the query address', async () => {
			expect(await valuesFor(oscMsg('/?', identity))).toMatchObject({
				desk_ip: '192.168.1.10',
				desk_name: 'WING-Compact-1',
			})
		})

		it('ignores replies that are not a WING identity', async () => {
			const values = await valuesFor(oscMsg('/*', 'X32,192.168.1.10,X32-1,X32,1.0'))
			expect(values).not.toHaveProperty('desk_ip')
			expect(values).not.toHaveProperty('desk_name')
		})
	})

	// Companion drops values of undefined variables, so an id without a definition never reaches the user
	it('only sets variables that are defined, for every console parameter', async () => {
		const definitions = readFileSync(SCHEMA_FILE, 'utf8')
			.trim()
			.split('\n')
			.slice(1)
			.map((line) => JSON.parse(line) as SchemaEntry)
		const messages = definitions.filter((d) => d.type !== 'node').map(eventFor)
		messages.push(oscMsg('/*', 'WING,192.168.1.10,WING-1,wing,0,3.1.1'))

		const defined = new Set(getAllVariables(getDeskModel()).map((v) => v.variableId))
		const values = await valuesFor(...messages)

		expect(Object.keys(values).filter((id) => !defined.has(id))).toEqual([])
	})

	it('sets every strip variable from the path its definition names', async () => {
		const strips = getAllVariables(getDeskModel()).filter(
			(v) => v.path !== undefined && /^(ch|aux|bus|mtx|main|dca|mgrp)\d+_/.test(v.variableId),
		)
		expect(strips.filter((v) => v.format === undefined).map((v) => v.variableId)).toEqual([])

		const values = await valuesFor(...strips.map((v) => oscMsg(v.path!, v.variableId.endsWith('_name') ? 'Vox' : 1)))

		expect(strips.filter((v) => !(v.variableId in values)).map((v) => v.variableId)).toEqual([])
	})

	it('defines a variable for every variable the model provides', () => {
		let definitions: CompanionVariableDefinitions = {}
		handler.on('create-variables', (defs: CompanionVariableDefinitions) => (definitions = defs))
		handler.setupVariables()

		expect(definitions['ch1_level']).toEqual({ name: expect.any(String) })
		expect(definitions['last_msg_path']).toEqual({ name: expect.any(String) })
	})

	describe('variable groups', () => {
		function definedWith(groups?: string[]): CompanionVariableDefinitions {
			let definitions: CompanionVariableDefinitions = {}
			handler.on('create-variables', (defs: CompanionVariableDefinitions) => (definitions = defs))
			handler.setupVariables(groups)
			return definitions
		}

		it('defines every group when none are given', () => {
			const definitions = definedWith()
			expect(definitions).toHaveProperty('ch1_bus1_level')
			expect(definitions).toHaveProperty('usb_play_state')
		})

		it('defines only the selected groups besides the strip basics', () => {
			const definitions = definedWith(['usb'])
			expect(definitions).toHaveProperty('ch1_level')
			expect(definitions).toHaveProperty('usb_play_state')
			expect(definitions).not.toHaveProperty('ch1_bus1_level')
			expect(definitions).not.toHaveProperty('wlive_link_status')
		})

		it('sets no values for variables of groups left out', async () => {
			definedWith(['usb'])
			const values = await valuesFor(
				oscMsg('/ch/1/fdr', -10),
				oscMsg('/ch/1/send/1/lvl', -5),
				oscMsg('/play/$actstate', 'PLAY'),
				oscMsg('/cards/wlive/$actlink', 'LINKED'),
			)
			expect(values).toMatchObject({ ch1_level: -10, usb_play_state: 'PLAY', last_msg_path: '/cards/wlive/$actlink' })
			expect(values).not.toHaveProperty('ch1_bus1_level')
			expect(values).not.toHaveProperty('wlive_link_status')
		})

		it('sets values for every group after redefining with all groups', async () => {
			definedWith([])
			definedWith()
			expect(await valuesFor(oscMsg('/ch/1/send/1/lvl', -5))).toMatchObject({ ch1_bus1_level: -5 })
		})
	})
})
