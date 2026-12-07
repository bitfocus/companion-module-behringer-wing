import { beforeEach, describe, expect, it } from 'vitest'
import { captureLogs } from '../../__tests__/log-capture.js'
import type { CompanionOptionValues } from '@companion-module/base'
import { FeedbackId } from '../utils.js'
import { createFakeInstance, type FakeInstance } from '../../__tests__/mock/instance.js'
import { getFeedback } from './helpers.js'

const logs = captureLogs()

const MAIN_ONLY = 'only channels, auxes and buses can be assigned to mains 1 to 4'

const cases: [FeedbackId, CompanionOptionValues, string][] = [
	[FeedbackId.Mute, { sel: '/fx/1', mute: '1' }, 'Mute: "/fx/1" has no mute'],
	[FeedbackId.FaderLevel, { sel: '/fx/1', comparison: 'gt', level: 0 }, 'Fader Level: "/fx/1" has no level'],
	[FeedbackId.FadeRunning, { target: 'fader', sel: '/fx/1' }, 'Fade Running: "/fx/1" has no level'],
	[
		FeedbackId.FadeRunning,
		{ target: 'send', src: '/main/1', dest: '/bus/2' },
		'Send Main 1 → Bus 2 skipped: no such send',
	],
	[FeedbackId.Solo, { sel: '/fx/1', solo: '1' }, 'Solo: "/fx/1" has no solo'],
	[FeedbackId.InsertOn, { insert: 'pre', sel: '/fx/1', on: '1' }, 'Insert On: "/fx/1" has no insert'],
	[FeedbackId.MainAssign, { sel: '/mtx/1', main: '/main/1' }, `Main Assign /mtx/1 → /main/1 skipped: ${MAIN_ONLY}`],
	[
		FeedbackId.StripAudible,
		{ sel: '/mtx/1', main: '/main/1', invert: true },
		`Strip Audible /mtx/1 → /main/1 skipped: ${MAIN_ONLY}`,
	],
	[FeedbackId.ProcessingOn, { sel: '/aux/1', process: 'gate' }, 'Processing On: "/aux/1" has no Gate'],
	[
		FeedbackId.TalkbackAssign,
		{ tb: 'A', dest: '/ch/1', assign: '1' },
		'Talkback Assign: talkback A cannot be assigned to "/ch/1"',
	],
	[FeedbackId.ChangedSinceStored, { parameter: 'fader', sel: '/fx/1' }, 'Changed Since Stored: "/fx/1" has no level'],
	[FeedbackId.ChangedSinceStored, { parameter: 'gain', input: '/bus/1' }, 'Changed Since Stored: "/bus/1" has no gain'],
	[
		FeedbackId.ChangedSinceStored,
		{ parameter: 'osc', path: 'ch/1/fdr' },
		'OSC path "ch/1/fdr" skipped: it must start with /',
	],
	[FeedbackId.OscValueMatches, { path: '', comparison: 'eq', value: '1' }, 'OSC path skipped: it is empty'],
	[FeedbackId.OscValue, { path: 'ch/1/fdr' }, 'OSC path "ch/1/fdr" skipped: it must start with /'],
]

describe('A feedback whose options name no target', () => {
	let fake: FakeInstance

	beforeEach(() => {
		fake = createFakeInstance()
	})

	it.each(cases)('%s %j reads as unset and warns once: %s', async (id, options, warning) => {
		expect(await getFeedback(fake, id).run(options)).toBeFalsy()
		expect(await getFeedback(fake, id).run(options, options)).toBeFalsy()
		expect(fake.ensureLoaded).not.toHaveBeenCalled()
		expect(logs.warn).toHaveBeenCalledOnce()
		expect(logs.warn).toHaveBeenCalledWith(warning)
	})
})
