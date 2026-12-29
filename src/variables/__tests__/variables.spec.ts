import { describe, expect, it } from 'vitest'
import { VariableGroups, getAllVariables, type VariableDefinition } from '../index.js'
import { getChannelSendVariables } from '../channel.js'
import { getBusSendVariables } from '../bus.js'
import { getGpioVariables } from '../gpio.js'
import { getTalkbackVariables } from '../talkback.js'
import { getDeskModel } from '../../models/index.js'
import { WingModel } from '../../models/types.js'
import type { ModelSpec } from '../../models/types.js'

const models = [WingModel.Full, WingModel.Compact, WingModel.Rack].map((id) => getDeskModel(id))

const byId = (vars: VariableDefinition[]): Map<string, VariableDefinition> =>
	new Map(vars.map((v) => [v.variableId, v]))

describe.each(models)('variables for the $label', (model: ModelSpec) => {
	const vars = getAllVariables(model)
	const ids = byId(vars)

	it('has unique variable ids', () => {
		expect(ids.size).toBe(vars.length)
	})

	it('uses only lowercase ids that Companion accepts', () => {
		for (const v of vars) expect(v.variableId).toMatch(/^[a-z0-9_]+$/)
	})

	it('covers the last strip of every kind and nothing beyond', () => {
		const last: [string, number][] = [
			['ch', model.channels],
			['aux', model.auxes],
			['bus', model.busses],
			['mtx', model.matrices],
			['main', model.mains],
			['dca', model.dcas],
			['mgrp', model.mutegroups],
		]
		for (const [prefix, count] of last) {
			expect(ids.has(`${prefix}${count}_name`)).toBe(true)
			expect(ids.has(`${prefix}${count + 1}_name`)).toBe(false)
		}
	})

	it('has one GPIO variable per desk GPIO', () => {
		expect(getGpioVariables(model).map((v) => v.variableId)).toEqual(
			Array.from({ length: model.gpio }, (_, i) => `gpio${i + 1}`),
		)
	})
})

describe('variable definitions', () => {
	const full = getDeskModel(WingModel.Full)
	const ids = byId(getAllVariables(full))

	it('only differs between models in the GPIO count', () => {
		const compact = getAllVariables(getDeskModel(WingModel.Compact)).map((v) => v.variableId)
		const fullIds = [...ids.keys()]
		expect(fullIds.filter((id) => !compact.includes(id))).toEqual(['gpio3', 'gpio4'])
		expect(compact.filter((id) => !ids.has(id))).toEqual([])
	})

	it('defines channel send variables for every bus, main and matrix', () => {
		const perChannel = full.busses * 5 + full.mains * 2 + full.matrices * 5
		expect(getChannelSendVariables(full)).toHaveLength(full.channels * perChannel)
	})

	it.each([
		['ch1_name', 'Channel 1 Name', '/ch/1/$name'],
		['aux2_name', 'Aux 2 Name', '/aux/2/$name'],
		['mtx3_name', 'Matrix 3 Name', '/mtx/3/$name'],
		['main4_name', 'Main 4 Name', '/main/4/$name'],
		['bus5_name', 'Bus 5 Name', '/bus/5/name'],
		['ch1_color', 'Channel 1 Color', '/ch/1/$col'],
		['aux2_color', 'Aux 2 Color', '/aux/2/$col'],
		['mtx3_color', 'Matrix 3 Color', '/mtx/3/$col'],
		['main4_color', 'Main 4 Color', '/main/4/$col'],
		['bus5_color', 'Bus 5 Color', '/bus/5/col'],
		['dca6_color', 'DCA 6 Color', '/dca/6/col'],
		['ch40_bus16_level', 'Channel 40 to Bus 16 Level', '/ch/40/send/16/lvl'],
		['ch3_mtx2_pan', 'Channel 3 to Matrix 2 Pan', '/ch/3/send/MX2/pan'],
		['ch3_mtx2_pan_link', 'Channel 3 to Matrix 2 Pan Link', '/ch/3/send/MX2/plink'],
		['aux8_bus16_pre_always_on', 'Aux 8 to Bus 16 Pre Always On', '/aux/8/send/16/pon'],
		['ch2_main4_mute', 'Channel 2 to Main 4 Mute', '/ch/2/main/4/on'],
		['aux8_mute', 'Aux 8 Mute', '/aux/8/mute'],
		['ch40_phantom', 'Channel 40 Phantom Power', '/ch/40/in/set/$vph'],
		['aux8_phantom', 'Aux 8 Phantom Power', '/aux/8/in/set/$vph'],
		['main1_mtx8_level', 'Main 1 to Matrix 8 Level', '/main/1/send/MX8/lvl'],
		['mtx8_level', 'Matrix 8 Level', '/mtx/8/fdr'],
		['ch40_effective_level', 'Channel 40 Effective Level', '/ch/40/$fdr'],
		['aux8_effective_level', 'Aux 8 Effective Level', '/aux/8/$fdr'],
		['bus16_effective_level', 'Bus 16 Effective Level', '/bus/16/$fdr'],
		['mtx8_effective_level', 'Matrix 8 Effective Level', '/mtx/8/$fdr'],
		['main4_effective_level', 'Main 4 Effective Level', '/main/4/$fdr'],
		['dca16_mute', 'DCA 16 Mute', '/dca/16/mute'],
		['mgrp8_mute', 'Mutegroup 8 Mute', '/mgrp/8/mute'],
		['gpio4', 'GPIO 4 state (true = pressed/connected)', '/$ctl/gpio/4/$state'],
		['wlive_2_sdstate', 'Wing Live Card 2 SD State', '/cards/wlive/2/$stat/sdstate'],
	])('%s is named "%s" and requested from %s', (id, name, path) => {
		expect(ids.get(id)).toMatchObject({ variableId: id, name, path })
	})

	// The console reports no DCA-affected level for DCAs themselves or for sends
	it('defines effective levels only for strips with a $fdr', () => {
		expect([...ids.keys()].filter((id) => id.endsWith('_effective_level'))).toHaveLength(
			full.channels + full.auxes + full.busses + full.matrices + full.mains,
		)
	})

	it('skips bus sends to the bus itself', () => {
		const busIds = getBusSendVariables(full).map((v) => v.variableId)
		expect(busIds).not.toContain('bus3_bus3_level')
		expect(busIds).toContain('bus3_bus4_level')
		expect(busIds.filter((id) => /^bus1_bus\d+_mute$/.test(id))).toHaveLength(full.busses - 1)
	})

	it('defines talkback assigns for both talkbacks to every bus, matrix and main', () => {
		const tb = byId(getTalkbackVariables(full))
		expect(tb.size).toBe(2 * (full.busses + full.matrices + full.mains))
		expect(tb.get('talkback_a_bus16_assign')?.path).toBe('/cfg/talk/A/B16')
		expect(tb.get('talkback_b_mtx1_assign')?.path).toBe('/cfg/talk/B/MX1')
		expect(tb.get('talkback_b_main4_assign')?.path).toBe('/cfg/talk/B/M4')
	})

	it.each([
		'usb_record_state',
		'usb_play_pos_mm_ss',
		'wlive_link_status',
		'wlive_1_session_len_hh_mm_ss',
		'wlive_2_pos_hh_mm_ss',
		'active_show_path',
		'active_scene_name',
		'sof_mode_index',
		'main_alt_status',
		'last_msg_path',
		'desk_ip',
		'desk_name',
	])('defines the desk-wide variable %s', (id) => {
		expect(ids.has(id)).toBe(true)
	})

	it('names the main_alt_status variable after the Global Main/Alt switch', () => {
		expect(ids.get('main_alt_status')?.name).toBe('Global Main/Alt')
	})

	it('gives bus variables a desk path like the other strips', () => {
		expect(ids.get('bus1_mute')?.path).toBe('/bus/1/mute')
	})
})

describe('variable groups', () => {
	const full = getDeskModel(WingModel.Full)
	const idsFor = (groups: string[]) => getAllVariables(full, groups).map((v) => v.variableId)
	const always = idsFor([])

	it('defines every group that is not opt-in by default', () => {
		const described = (vars: VariableDefinition[]) =>
			vars.map(({ variableId, name, path }) => ({ variableId, name, path }))
		expect(described(getAllVariables(full))).toEqual(
			described(
				getAllVariables(
					full,
					VariableGroups.filter((g) => !g.optIn).map((g) => g.id),
				),
			),
		)
		expect(getAllVariables(full)).toHaveLength(8078)
	})

	it('leaves the opt-in meter groups out by default', () => {
		expect(getAllVariables(full).some((v) => v.variableId.includes('_meter_'))).toBe(false)
		expect(VariableGroups.filter((g) => g.optIn).map((g) => g.id)).toEqual([
			'meters-ch',
			'meters-aux',
			'meters-bus',
			'meters-main',
			'meters-mtx',
		])
	})

	it('always defines the strip basics and the status variables', () => {
		expect(always).toHaveLength(640)
		for (const id of ['ch1_name', 'ch40_color', 'aux8_gain', 'bus16_pan', 'mtx8_level', 'main4_mute', 'dca16_name']) {
			expect(always).toContain(id)
		}
		expect(always).toEqual(expect.arrayContaining(['mgrp8_mute', 'desk_ip', 'last_msg_path']))
	})

	it.each([
		['channel-sends', 5120, 'ch40_mtx8_pan_link'],
		['aux-sends', 1024, 'aux8_bus16_pre_always_on'],
		['bus-sends', 1104, 'bus1_bus2_pan'],
		['main-sends', 64, 'main4_mtx8_mute'],
		['talkback', 56, 'talkback_b_main4_assign'],
		['usb', 18, 'usb_play_state'],
		['wlive', 35, 'wlive_2_sdfree_ss'],
		['show-control', 13, 'active_scene_name'],
		['gpio', 4, 'gpio4'],
		['meters-ch', 160, 'ch40_meter_out_r'],
		['meters-aux', 32, 'aux8_meter_out_r'],
		['meters-bus', 64, 'bus16_meter_out_r'],
		['meters-main', 16, 'main4_meter_out_r'],
		['meters-mtx', 32, 'mtx8_meter_out_r'],
	])('the %s group adds %i variables such as %s', (group, count, sample) => {
		const ids = idsFor([group])
		expect(ids).toHaveLength(always.length + count)
		expect(ids).toContain(sample)
		expect(always).not.toContain(sample)
	})

	it('ignores unknown group ids', () => {
		expect(idsFor(['no-such-group'])).toEqual(always)
	})
})

describe('meter variables', () => {
	const full = getDeskModel(WingModel.Full)
	const meters = byId(getAllVariables(full, ['meters-ch']).filter((v) => v.variableId.includes('_meter_')))

	it('gives every channel input and output meters for left and right', () => {
		expect([...meters.keys()].slice(0, 4)).toEqual([
			'ch1_meter_in_l',
			'ch1_meter_in_r',
			'ch1_meter_out_l',
			'ch1_meter_out_r',
		])
		expect(meters.size).toBe(full.channels * 4)
		expect(meters.has('ch41_meter_in_l')).toBe(false)
	})

	it.each([
		['ch1_meter_in_l', 'Channel 1 Meter Input Left'],
		['ch1_meter_in_r', 'Channel 1 Meter Input Right'],
		['ch40_meter_out_l', 'Channel 40 Meter Output Left'],
		['ch40_meter_out_r', 'Channel 40 Meter Output Right'],
	])('names %s "%s" and requests no OSC path for it', (id, name) => {
		expect(meters.get(id)).toEqual({ variableId: id, name })
	})
})

describe('monitor level variables', () => {
	it.each(models)('read the reported level on the $label', (model) => {
		const ids = byId(getAllVariables(model, []))
		expect(ids.get('mon1_level')).toMatchObject({ name: 'Monitor 1 (Phones) Level', path: '/cfg/mon/1/$lvl' })
		expect(ids.get('mon2_level')).toMatchObject({ name: 'Monitor 2 (Speakers) Level', path: '/cfg/mon/2/$lvl' })
		expect(ids.get('mon2_level')?.format?.(-12.34)).toBe(-12.3)
		expect(ids.get('mon2_level')?.format?.(-144)).toBe('-oo')
	})
})
