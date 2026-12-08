import { describe, expect, it } from 'vitest'
import type {
	CompanionMigrationAction,
	CompanionMigrationFeedback,
	CompanionMigrationOptionValues,
	CompanionStaticUpgradeProps,
} from '@companion-module/base'
import { UpgradeScripts } from '../upgrades.js'
import type { WingConfig } from '../config.js'

const [
	recorderStateScript,
	legacyVariablesScript,
	mainDestScript,
	consolePortScript,
	sendMuteScript,
	eqParameterScript,
	eqModelIdScript,
	sendOscScript,
	sendSourcesScript,
	globalMainAltScript,
	requestLimitsScript,
	protocolScript,
] = UpgradeScripts

const context = { currentConfig: {} as WingConfig }

function value<T>(v: T) {
	return { isExpression: false as const, value: v }
}

function action(actionId: string, options: CompanionMigrationOptionValues): CompanionMigrationAction {
	return { id: 'a1', controlId: 'bank:1', actionId, options }
}

function feedback(feedbackId: string, options: CompanionMigrationOptionValues): CompanionMigrationFeedback {
	return { id: 'f1', controlId: 'bank:1', feedbackId, options }
}

function props(
	partial: Partial<CompanionStaticUpgradeProps<WingConfig, undefined>>,
): CompanionStaticUpgradeProps<WingConfig, undefined> {
	return { config: null, secrets: null, actions: [], feedbacks: [], ...partial }
}

describe('upgrade scripts', () => {
	it('keeps every script in place, since Companion tracks them by index', () => {
		expect(UpgradeScripts).toHaveLength(12)
	})

	describe('v2.2.0 recorder state', () => {
		it('replaces the old stateText option with state REC', () => {
			const result = recorderStateScript(
				context,
				props({ feedbacks: [feedback('recorder-state', { stateText: value('Recording') })] }),
			)
			expect(result.updatedFeedbacks).toHaveLength(1)
			expect(result.updatedFeedbacks[0].options).toEqual({ state: value('REC') })
		})

		it('fills config defaults without overwriting existing values', () => {
			const result = recorderStateScript(context, props({ config: { fadeUpdateRate: 25 } }))
			expect(result.updatedConfig).toMatchObject({
				fadeUpdateRate: 25,
				statusPollUpdateRate: 3000,
				prefetchVariablesOnStartup: true,
				subscriptionInterval: 9000,
			})
		})
	})

	describe('v3.0.0 legacy "Use Variables" options', () => {
		it('turns set-sof into a toggle so it keeps its old behaviour', () => {
			const result = legacyVariablesScript(context, props({ actions: [action('set-sof', {})] }))
			expect(result.updatedActions[0].options.toggle).toEqual(value(true))
		})

		it('converts a variable text field into an expression on the matching option', () => {
			const result = legacyVariablesScript(
				context,
				props({
					actions: [
						action('set-fader', {
							fader: value(0),
							fader_use_variables: value(true),
							fader_variables: value('$(internal:custom_level)'),
						}),
					],
				}),
			)
			const options = result.updatedActions[0].options
			expect(options.fader?.isExpression).toBe(true)
			expect(options.fader_use_variables).toBeUndefined()
			expect(options.fader_variables).toBeUndefined()
		})

		it('drops the variable fields but keeps the static value when variables were off', () => {
			const result = legacyVariablesScript(
				context,
				props({
					actions: [
						action('set-fader', {
							fader: value(-10),
							fader_use_variables: value(false),
							fader_variables: value('$(internal:custom_level)'),
						}),
					],
				}),
			)
			expect(result.updatedActions[0].options).toEqual({ fader: value(-10) })
		})

		it('maps the legacy -oo text to -144 dB', () => {
			const result = legacyVariablesScript(context, props({ actions: [action('set-gain', { gain: value('-oo') })] }))
			expect(result.updatedActions[0].options.gain).toEqual(value(-144))
		})

		it('converts fader delta percentages to a dB fraction', () => {
			const result = legacyVariablesScript(
				context,
				props({
					actions: [
						action('fader-delta', {
							delta_use_percentage: value(true),
							delta_percent: value(50),
						}),
					],
				}),
			)
			expect(result.updatedActions[0].options).toEqual({ delta: value(0.5) })
		})

		it('only converts dim to a number on actions where it was a number', () => {
			const result = legacyVariablesScript(
				context,
				props({
					actions: [action('talkback-monitor-dim', { dim: value('6') }), action('other-action', { dim: value('6') })],
				}),
			)
			expect(result.updatedActions).toHaveLength(1)
			expect(result.updatedActions[0].actionId).toBe('talkback-monitor-dim')
			expect(result.updatedActions[0].options.dim).toEqual(value(6))
		})

		it('leaves untouched actions out of the result', () => {
			const result = legacyVariablesScript(context, props({ actions: [action('set-mute', { mute: value(1) })] }))
			expect(result.updatedActions).toEqual([])
		})
	})

	describe('v3.0.0 single send destination', () => {
		it('moves mainDest into dest for plain Main sources', () => {
			const result = mainDestScript(
				context,
				props({
					actions: [action('send-level', { src: value('/main/1'), dest: value('/bus/1'), mainDest: value('/mtx/2') })],
				}),
			)
			expect(result.updatedActions[0].options).toEqual({ src: value('/main/1'), dest: value('/mtx/2') })
		})

		it('keeps dest for other sources and still drops mainDest', () => {
			const result = mainDestScript(
				context,
				props({
					feedbacks: [feedback('send-mute', { src: value('/ch/1'), dest: value('/bus/1'), mainDest: value('/mtx/2') })],
				}),
			)
			expect(result.updatedFeedbacks[0].options).toEqual({ src: value('/ch/1'), dest: value('/bus/1') })
		})

		it('does not report options without mainDest as changed', () => {
			const result = mainDestScript(context, props({ actions: [action('send-level', { src: value('/ch/1') })] }))
			expect(result.updatedActions).toEqual([])
		})
	})

	describe('console port', () => {
		it('sets 2223 on configs without a console port', () => {
			const result = consolePortScript(context, props({ config: { host: '10.0.0.5' } }))
			expect(result.updatedConfig).toEqual({ host: '10.0.0.5', consolePort: 2223 })
		})

		it('leaves a set console port alone', () => {
			const result = consolePortScript(context, props({ config: { host: '10.0.0.5', consolePort: 4000 } }))
			expect(result.updatedConfig).toBeNull()
		})

		it('leaves a missing config alone', () => {
			expect(consolePortScript(context, props({})).updatedConfig).toBeNull()
		})
	})

	describe('send mute feedback fix', () => {
		const sendMute = (mute?: CompanionMigrationOptionValues[string]) =>
			feedback('send-mute', { src: value('/ch/1'), dest: value('/bus/2'), ...(mute ? { mute } : {}) })

		it.each([
			['1', '0'],
			['0', '1'],
			[1, '0'],
			[0, '1'],
		])('swaps Mute and Unmute so the button keeps its state (%s -> %s)', (before, after) => {
			const result = sendMuteScript(context, props({ feedbacks: [sendMute(value(before))] }))
			expect(result.updatedFeedbacks[0].options.mute).toEqual(value(after))
		})

		it('treats a missing option as the old default Mute', () => {
			const result = sendMuteScript(context, props({ feedbacks: [sendMute()] }))
			expect(result.updatedFeedbacks[0].options.mute).toEqual(value('0'))
		})

		it('inverts an expression into the text of a choice', () => {
			const result = sendMuteScript(
				context,
				props({ feedbacks: [sendMute({ isExpression: true, value: '$(internal:custom_m)' })] }),
			)
			expect(result.updatedFeedbacks[0].options.mute).toEqual({
				isExpression: true,
				value: "($(internal:custom_m)) == 0 ? '1' : '0'",
			})
		})

		it('leaves other feedbacks and actions alone', () => {
			const result = sendMuteScript(
				context,
				props({
					feedbacks: [feedback('mute', { sel: value('/ch/1'), mute: value('1') })],
					actions: [action('send-mute', { src: value('/ch/1'), dest: value('/bus/2'), mute: value('1') })],
				}),
			)
			expect(result.updatedFeedbacks).toEqual([])
			expect(result.updatedActions).toEqual([])
		})
	})
	describe('Set Channel EQ Parameter to Set Channel EQ Model', () => {
		const eqParameter = (options: CompanionMigrationOptionValues) => action('set-channel-eq-parameter', options)

		it.each(['STD', 'SOUL', 'E88', 'E84', 'F110', 'PULSAR', 'MACH'])(
			'keeps the channel and model %s and drops the band',
			(model) => {
				const result = eqParameterScript(
					context,
					props({ actions: [eqParameter({ channel: value('/ch/7'), model: value(model), band: value('2') })] }),
				)
				expect(result.updatedActions).toHaveLength(1)
				expect(result.updatedActions[0].actionId).toBe('set-channel-eq-type')
				expect(result.updatedActions[0].options).toEqual({ channel: value('/ch/7'), model: value(model) })
			},
		)

		it('keeps expressions for the channel and model', () => {
			const channel = { isExpression: true, value: '$(internal:custom_ch)' }
			const model = { isExpression: true, value: '$(internal:custom_model)' }
			const result = eqParameterScript(context, props({ actions: [eqParameter({ channel, model, band: value('l') })] }))
			expect(result.updatedActions[0].options).toEqual({ channel, model })
		})

		it('falls back to the Set Channel EQ Model defaults for missing or unknown values', () => {
			const result = eqParameterScript(
				context,
				props({ actions: [eqParameter({ channel: value(3), model: value('GEQ'), band: value('h') })] }),
			)
			expect(result.updatedActions[0].options).toEqual({ channel: value('/ch/1'), model: value('STD') })
			const empty = eqParameterScript(context, props({ actions: [eqParameter({})] }))
			expect(empty.updatedActions[0].options).toEqual({ channel: value('/ch/1'), model: value('STD') })
		})

		it('leaves other actions and feedbacks alone', () => {
			const result = eqParameterScript(
				context,
				props({
					actions: [action('set-channel-eq-type', { channel: value('/ch/1'), model: value('STD') })],
					feedbacks: [feedback('mute', { sel: value('/ch/1'), mute: value('1') })],
				}),
			)
			expect(result.updatedActions).toEqual([])
			expect(result.updatedFeedbacks).toEqual([])
		})
	})

	describe('Mach EQ4 model id', () => {
		const eqModel = (model: CompanionMigrationOptionValues['model']) =>
			action('set-channel-eq-type', { channel: value('/ch/3'), model })

		it('rewrites MACH to MACH4 in Set Channel EQ Model', () => {
			const result = eqModelIdScript(context, props({ actions: [eqModel(value('MACH'))] }))
			expect(result.updatedActions).toHaveLength(1)
			expect(result.updatedActions[0].options).toEqual({ channel: value('/ch/3'), model: value('MACH4') })
		})

		it('leaves other models, expressions, other actions and feedbacks alone', () => {
			const result = eqModelIdScript(
				context,
				props({
					actions: [
						eqModel(value('STD')),
						eqModel(value('MACH4')),
						eqModel({ isExpression: true, value: '"MACH"' }),
						action('set-channel-filter-model', { channel: value('/ch/1'), model: value('MACH') }),
					],
					feedbacks: [feedback('mute', { sel: value('/ch/1'), model: value('MACH') })],
				}),
			)
			expect(result.updatedActions).toEqual([])
			expect(result.updatedFeedbacks).toEqual([])
		})

		it('fixes a Set Channel EQ Parameter action converted by the previous script', () => {
			const converted = eqParameterScript(
				context,
				props({
					actions: [
						action('set-channel-eq-parameter', { channel: value('/ch/7'), model: value('MACH'), band: value('2') }),
					],
				}),
			)
			const result = eqModelIdScript(context, props({ actions: converted.updatedActions }))
			expect(result.updatedActions).toHaveLength(1)
			expect(result.updatedActions[0].actionId).toBe('set-channel-eq-type')
			expect(result.updatedActions[0].options).toEqual({ channel: value('/ch/7'), model: value('MACH4') })
		})
	})

	describe('Send Command actions to Send OSC', () => {
		it('turns Send Command into a get', () => {
			const result = sendOscScript(context, props({ actions: [action('send-command', { cmd: value('/ch/1/mute') })] }))
			expect(result.updatedActions).toHaveLength(1)
			expect(result.updatedActions[0].actionId).toBe('send-osc')
			expect(result.updatedActions[0].options).toEqual({
				path: value('/ch/1/mute'),
				type: value('none'),
				value: value(''),
			})
		})

		it('sends the number of Send Command with Number as an integer, as before', () => {
			const result = sendOscScript(
				context,
				props({ actions: [action('send-command-with-number', { cmd: value('/ch/1/mute'), num: value('-1') })] }),
			)
			expect(result.updatedActions[0].actionId).toBe('send-osc')
			expect(result.updatedActions[0].options).toEqual({
				path: value('/ch/1/mute'),
				type: value('int'),
				value: value('-1'),
			})
		})

		it('sends the value of Send Command with String as a string, keeping expressions', () => {
			const name = { isExpression: true, value: '$(internal:time_hms)' }
			const result = sendOscScript(
				context,
				props({
					actions: [
						action('send-command-with-string', { cmd: { isExpression: true, value: '"/ch/1/name"' }, val: name }),
					],
				}),
			)
			expect(result.updatedActions[0].actionId).toBe('send-osc')
			expect(result.updatedActions[0].options).toEqual({
				path: { isExpression: true, value: '"/ch/1/name"' },
				type: value('string'),
				value: name,
			})
		})

		it('fills a missing path or value with an empty text', () => {
			const result = sendOscScript(context, props({ actions: [action('send-command-with-number', {})] }))
			expect(result.updatedActions[0].options).toEqual({ path: value(''), type: value('int'), value: value('') })
		})

		it('leaves other actions and feedbacks alone', () => {
			const result = sendOscScript(
				context,
				props({
					actions: [action('set-mute', { sel: value('/ch/1'), mute: value('1') })],
					feedbacks: [feedback('mute', { sel: value('/ch/1') })],
				}),
			)
			expect(result.updatedActions).toEqual([])
			expect(result.updatedFeedbacks).toEqual([])
		})
	})

	describe('v3.0.0 several send sources', () => {
		it.each(['set-send-fader', 'set-send-panorama', 'set-send-mute', 'set-send-tap'])(
			'turns the single From of %s into a one-item list',
			(actionId) => {
				const result = sendSourcesScript(
					context,
					props({ actions: [action(actionId, { src: value('/ch/3'), dest: value('/bus/1') })] }),
				)
				expect(result.updatedActions).toHaveLength(1)
				expect(result.updatedActions[0].options).toEqual({ src: value(['/ch/3']), dest: value('/bus/1') })
			},
		)

		it('keeps an expression, whose text the actions read as a list', () => {
			const src = { isExpression: true, value: '$(internal:custom_src)' }
			const result = sendSourcesScript(context, props({ actions: [action('set-send-fader', { src })] }))
			expect(result.updatedActions).toEqual([])
		})

		it('leaves the other send actions and the feedbacks with a single From', () => {
			const result = sendSourcesScript(
				context,
				props({
					actions: [action('store-send-fader', { src: value('/ch/1') }), action('set-send-fader', { src: value([]) })],
					feedbacks: [feedback('send-mute', { src: value('/ch/1') })],
				}),
			)
			expect(result.updatedActions).toEqual([])
			expect(result.updatedFeedbacks).toEqual([])
		})
	})

	describe('the whole chain on a v2.3.1 send that used variables', () => {
		function upgrade(
			partial: Partial<CompanionStaticUpgradeProps<WingConfig, undefined>>,
		): CompanionStaticUpgradeProps<WingConfig, undefined> {
			const upgraded = props(partial)
			for (const script of UpgradeScripts) {
				const result = script(context, upgraded)
				const updated = new Map(result.updatedActions.map((a) => [a.id, a]))
				upgraded.actions = upgraded.actions.map((a) => updated.get(a.id) ?? a)
				const updatedFeedbacks = new Map(result.updatedFeedbacks.map((f) => [f.id, f]))
				upgraded.feedbacks = upgraded.feedbacks.map((f) => updatedFeedbacks.get(f.id) ?? f)
			}
			return upgraded
		}

		const v231SendOptions = {
			src: value('/main/1'),
			dest: value('/bus/1'),
			mainDest: value('/mtx/2'),
			send_src_dest_use_variables: value(true),
			send_src_variables: value('$(internal:custom_src)'),
			send_dest_variables: value('$(internal:custom_dest)'),
		}

		it('keeps the variables of a Set Send Level action as From and To', () => {
			const { actions } = upgrade({
				actions: [action('set-send-fader', { ...v231SendOptions, level: value(-10) })],
			})
			expect(actions[0].options).toEqual({
				src: { isExpression: true, value: '$(internal:custom_src)' },
				dest: { isExpression: true, value: '$(internal:custom_dest)' },
				level: value(-10),
			})
		})

		it('keeps the variables of a Send Mute feedback and inverts its Mute', () => {
			const { feedbacks } = upgrade({ feedbacks: [feedback('send-mute', { ...v231SendOptions, mute: value('1') })] })
			expect(feedbacks[0].options).toEqual({
				src: { isExpression: true, value: '$(internal:custom_src)' },
				dest: { isExpression: true, value: '$(internal:custom_dest)' },
				mute: value('0'),
			})
		})
	})

	describe('Global Main/Alt', () => {
		it('moves Set Main/Alt Switch actions to the corrected id and keeps their options', () => {
			const result = globalMainAltScript(context, props({ actions: [action('main-alt-swtich', { sel: value('1') })] }))
			expect(result.updatedActions).toHaveLength(1)
			expect(result.updatedActions[0].actionId).toBe('main-alt-switch')
			expect(result.updatedActions[0].options).toEqual({ sel: value('1') })
		})

		it.each([
			['1', '0'],
			['0', '1'],
			[1, '0'],
			[0, '1'],
		])('swaps the feedback value to the console value of the same choice (%s -> %s)', (before, after) => {
			const result = globalMainAltScript(
				context,
				props({ feedbacks: [feedback('main-alt-switch', { sel: value(before) })] }),
			)
			expect(result.updatedFeedbacks[0].options.sel).toEqual(value(after))
		})

		it('treats a missing feedback option as the old default Main', () => {
			const result = globalMainAltScript(context, props({ feedbacks: [feedback('main-alt-switch', {})] }))
			expect(result.updatedFeedbacks[0].options.sel).toEqual(value('0'))
		})

		it('inverts a feedback expression into the text of a choice', () => {
			const result = globalMainAltScript(
				context,
				props({
					feedbacks: [feedback('main-alt-switch', { sel: { isExpression: true, value: '$(internal:custom_s)' } })],
				}),
			)
			expect(result.updatedFeedbacks[0].options.sel).toEqual({
				isExpression: true,
				value: "($(internal:custom_s)) == 0 ? '1' : '0'",
			})
		})

		it('leaves the already-correct action id and other actions and feedbacks alone', () => {
			const result = globalMainAltScript(
				context,
				props({
					actions: [
						action('main-alt-switch', { sel: value('1') }),
						action('set-main-alt', { channel: value('/ch/1'), main_alt: value('1') }),
					],
					feedbacks: [feedback('mute', { sel: value('/ch/1') })],
				}),
			)
			expect(result.updatedActions).toEqual([])
			expect(result.updatedFeedbacks).toEqual([])
		})
	})

	describe('startup variable request limits', () => {
		it('clamps saved values into the measured ranges', () => {
			const result = requestLimitsScript(
				context,
				props({
					config: { host: '10.0.0.5', startupVariableRequestChunkSize: 500, startupVariableRequestChunkWait: 10 },
				}),
			)
			expect(result.updatedConfig).toEqual({
				host: '10.0.0.5',
				startupVariableRequestChunkSize: 200,
				startupVariableRequestChunkWait: 20,
			})
		})

		it('raises the chunk size the v2.2.0 script filled in', () => {
			const result = requestLimitsScript(
				context,
				props({ config: { startupVariableRequestChunkSize: 10, startupVariableRequestChunkWait: 1000 } }),
			)
			expect(result.updatedConfig).toEqual({
				startupVariableRequestChunkSize: 100,
				startupVariableRequestChunkWait: 100,
			})
		})

		it('leaves values in range alone', () => {
			const result = requestLimitsScript(
				context,
				props({ config: { startupVariableRequestChunkSize: 150, startupVariableRequestChunkWait: 50 } }),
			)
			expect(result.updatedConfig).toBeNull()
		})

		it('leaves unset values and a missing config alone', () => {
			expect(requestLimitsScript(context, props({ config: { host: '10.0.0.5' } })).updatedConfig).toBeNull()
			expect(requestLimitsScript(context, props({})).updatedConfig).toBeNull()
		})
	})

	describe('protocol option', () => {
		it('turns the native trial into the native protocol', () => {
			const result = protocolScript(context, props({ config: { host: '10.0.0.5', nativeTrial: true } as WingConfig }))
			expect(result.updatedConfig).toEqual({ host: '10.0.0.5', protocol: 'native' })
		})

		it('drops a trial that was off, leaving the protocol unset', () => {
			const result = protocolScript(context, props({ config: { host: '10.0.0.5', nativeTrial: false } as WingConfig }))
			expect(result.updatedConfig).toEqual({ host: '10.0.0.5' })
		})

		it('leaves configs without the trial and a missing config alone', () => {
			expect(protocolScript(context, props({ config: { host: '10.0.0.5' } })).updatedConfig).toBeNull()
			expect(protocolScript(context, props({})).updatedConfig).toBeNull()
		})
	})
})
