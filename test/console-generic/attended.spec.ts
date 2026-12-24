import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import { describe, expect, test } from 'vitest'
import {
	NEEDS_ORDER,
	type AttendedCheck,
	type Answer,
	type AutoCtx,
	type CheckResult,
	type PersonCtx,
} from './checks.ts'
import { attendedChecks, runAttended, waitShowing } from './attended.ts'
import { askOver, openPromptServer } from './prompt-server.ts'
import { createReporter } from './reporter.ts'
import { unattendedChecks } from './session.ts'
import type { Plan } from './plan.ts'

function scripted(answers: Answer[]): { ctx: PersonCtx; asked: string[] } {
	const asked: string[] = []
	const ctx = {
		protocol: 'osc',
		reporter: createReporter({ write: () => {} }, 10),
		prompt: async (todo: string) => {
			asked.push(todo)
			return answers.shift() ?? 'timeout'
		},
		waitFor: async () => true,
	} as unknown as PersonCtx
	return { ctx, asked }
}

function check(name: string, needs: AttendedCheck['needs'], prompts = 1): AttendedCheck {
	return {
		kind: 'attended',
		name,
		needs,
		setup: needs,
		run: async (ctx) => {
			for (let i = 0; i < prompts; i++) {
				const answer = await ctx.prompt(`${name} ${i}`, 'x')
				if (answer !== 'done')
					return [{ id: name, section: 'attended', protocol: 'osc', outcome: 'skip', note: answer }]
			}
			return [{ id: name, section: 'attended', protocol: 'osc', outcome: 'pass' }]
		},
	}
}

describe('the attended session', () => {
	test('groups by setup, so each physical step happens once', async () => {
		const { ctx, asked } = scripted(['done', 'done', 'done'])
		await runAttended(ctx, [check('delete', 'delete'), check('cable', 'cable'), check('scene', 'scene')])
		expect(asked).toEqual(['cable 0', 'scene 0', 'delete 0'])
	})

	test('s skips one check, g the rest of its group, and a timeout counts as a skip', async () => {
		const { ctx } = scripted(['timeout', 'skip', 'skip-group'])
		const results = await runAttended(ctx, [
			check('a', 'desk'),
			check('b', 'desk'),
			check('c', 'desk'),
			check('d', 'cable'),
		])
		expect(results.map((r) => [r.id, r.outcome, r.note])).toEqual([
			['d', 'skip', 'timeout'],
			['a', 'skip', 'skip'],
			['b', 'skip', 'skip-group'],
			['c', 'skip', 'group skipped'],
		])
	})

	test('the prompt server reads the answer from its input and times out without one', async () => {
		const input = new PassThrough()
		let written = ''
		const server = await openPromptServer(input, (t) => (written += t))
		const answer = askOver(server.port, { todo: 'Pull the cable', checks: 'the feedback', timeoutMs: 5000 })
		await new Promise((r) => setTimeout(r, 50))
		input.write('g\n')
		expect(await answer).toBe('skip-group')
		expect(await askOver(server.port, { todo: 'Plug it in', checks: 'Ok', timeoutMs: 50 })).toBe('timeout')
		expect(written).toContain('  → Pull the cable\n    checks: the feedback\n')
		await server.close()
	})

	test('a save prompt goes ahead only on an explicit yes', async () => {
		const input = new PassThrough()
		const server = await openPromptServer(input, () => {})
		const ask = async (line: string): Promise<string> => {
			const answer = askOver(server.port, { todo: 'Save?', checks: 'y', timeoutMs: 5000, confirm: 'y' })
			await new Promise((r) => setTimeout(r, 50))
			input.write(`${line}\n`)
			return answer
		}
		expect(await ask('')).toBe('skip')
		expect(await ask('n')).toBe('skip')
		expect(await ask('g')).toBe('skip')
		expect(await ask('y')).toBe('done')
		expect(await ask('YES')).toBe('done')
		await server.close()
	})

	test('a delete goes ahead only when its target is typed in full', async () => {
		const input = new PassThrough()
		let written = ''
		const server = await openPromptServer(input, (t) => (written += t))
		const confirm = { typed: 'FORMAT SD1' }
		const ask = async (line: string): Promise<string> => {
			const answer = askOver(server.port, { todo: 'Format SD card 1', checks: 'the text', timeoutMs: 5000, confirm })
			await new Promise((r) => setTimeout(r, 50))
			input.write(`${line}\n`)
			return answer
		}
		expect(await ask('FORMAT SD1')).toBe('done')
		expect(await ask('  FORMAT SD1 ')).toBe('done')
		for (const wrong of ['y', 'yes', '', 'format sd1', 'FORMAT SD2', 'FORMAT', 'g', 'a'])
			expect(await ask(wrong), JSON.stringify(wrong)).toBe('skip')
		expect(await askOver(server.port, { todo: 'Format SD card 1', checks: 'the text', timeoutMs: 50, confirm })).toBe(
			'timeout',
		)
		expect(written).toContain('Format SD card 1')
		expect(written).toContain('type FORMAT SD1 to go ahead')
		expect(written).toContain('THIS DELETES DATA')
		await server.close()
	})

	test('g at a delete prompt skips only that delete, not the ones after it', async () => {
		const answers: Answer[] = ['skip', 'done']
		const asked: string[] = []
		const ctx = {
			protocol: 'osc',
			reporter: createReporter({ write: () => {} }, 10),
			prompt: async (todo: string, _w: string, confirm?: unknown) => {
				asked.push(`${todo} ${JSON.stringify(confirm)}`)
				return answers.shift() ?? 'timeout'
			},
			waitFor: async () => true,
		} as unknown as PersonCtx
		const typed = (name: string): AttendedCheck => ({
			kind: 'attended',
			name,
			needs: 'delete',
			setup: 'card',
			run: async (c) => [
				{
					id: name,
					section: 'attended',
					protocol: 'osc',
					outcome: (await c.prompt(name, 'x', { typed: name })) === 'done' ? 'pass' : 'skip',
				},
			],
		})
		const results = await runAttended(ctx, [typed('one'), typed('two')])
		expect(results.map((r) => r.outcome)).toEqual(['skip', 'pass'])
		expect(asked).toEqual(['one {"typed":"one"}', 'two {"typed":"two"}'])
	})

	test('the delete checks come last, each with its own target to type', () => {
		const checks = attendedChecks()
		expect(checks.filter((c) => c.needs === 'delete').map((c) => c.name)).toEqual([
			'Delete Marker',
			'Delete Session',
			'Format Card',
		])
		expect(NEEDS_ORDER.at(-1)).toBe('delete')
	})

	test('the unattended checks get no way to prompt', () => {
		const plan = { classes: [], feedbackClasses: [] } as unknown as Plan
		for (const c of unattendedChecks(plan)) expect(c.kind).toBe('unattended')
		const auto: Record<keyof AutoCtx, true> = {
			protocol: true,
			emulator: true,
			plan: true,
			module: true,
			client: true,
			native: true,
			reporter: true,
			allow: true,
			refuses: true,
			remember: true,
			quarantined: true,
		}
		expect(Object.keys(auto)).not.toContain('prompt')
	})
})

describe('a wait in the attended session', () => {
	test('shows the elapsed time and what it has seen, once a few seconds have passed', async () => {
		let written = ''
		const waitFor = waitShowing(createReporter({ write: (t) => void (written += t) }, 1), 1000)
		let seen = 'off'
		setTimeout(() => (seen = 'on'), 3300)
		expect(
			await waitFor(
				() => false,
				3600,
				() => `Signal Present is ${seen}`,
			),
		).toBe(false)
		expect(written).toMatch(
			/waiting 0:03 of 0:03 · Signal Present is off\n.*waiting 0:03 of 0:03 · Signal Present is on\n$/s,
		)
		expect(
			await waitFor(
				() => true,
				3600,
				() => 'never shown',
			),
		).toBe(true)
		expect(written).not.toContain('never shown')
	}, 10_000)
})

test('the cable step says what to do and what it checks, and ends with the values it saw', async () => {
	let written = ''
	const asked: string[] = []
	const feedback = { value: true as boolean, remove: () => {} }
	const ctx = {
		protocol: 'osc',
		emulator: false,
		reporter: createReporter({ write: (t: string) => void (written += t) }, 10),
		module: {
			host: {
				feedbackDefinitions: { 'connection-state': { name: 'Connection State', options: [] } },
				placeFeedback: () => feedback,
			},
		},
		prompt: async (todo: string, checks: string) => {
			asked.push(`${todo} | ${checks}`)
			feedback.value = !feedback.value
			return 'done'
		},
		waitFor: waitShowing(createReporter({ write: () => {} }, 1), 1000),
	} as unknown as PersonCtx
	const results = await runAttended(
		ctx,
		attendedChecks().filter((c) => c.needs === 'cable'),
	)
	expect(asked).toEqual([
		'Pull the network cable out of the console, then press Enter | the Connection State feedback changes (now true)',
		'Plug the network cable back into the console, then press Enter | the Connection State feedback comes back (now false)',
	])
	expect(results[0].outcome).toBe('pass')
	expect(written).toMatch(/✓ Connection State: true → false\n/)
	expect(written).toMatch(/✓ Connection State follows the cable {2}true → false → true {2}\d+ ms\n/)
})

interface Recalls {
	scenes?: string[]
	busyMs?: number
}

function desk({ scenes = ['Opening', 'Interval', 'Encore'], busyMs = 0 }: Recalls = {}) {
	let active = 1
	let busyUntil = 0
	const port = new EventEmitter()
	const sent: { address: string; args: { type: string; value: number | string }[]; blocked: boolean; at: number }[] = []
	const variables: Record<string, number> = { active_scene_number: 1 }
	const go = (index: number): void => {
		sent.push({
			address: '/$ctl/lib/$actionidx',
			args: [{ type: 'i', value: index }],
			blocked: false,
			at: performance.now(),
		})
		if (performance.now() < busyUntil) return
		active = index
		// The console reports the recall in events for a while, and the module's variable follows on the trailing edge.
		busyUntil = performance.now() + busyMs
		for (let t = 0; t < busyMs; t += 100) setTimeout(() => port.emit('message', { address: '/$ctl/lib/$actidx' }), t)
		setTimeout(() => (variables.active_scene_number = index), 300)
	}
	const map = new Map(scenes.map((s, i) => [s, i + 1]))
	const ctx = {
		protocol: 'osc',
		emulator: false,
		plan: {
			classes: [
				{ id: 'A33', key: 'unknown number $ save', tier: 'attended', actions: ['save-now'] },
				{
					id: 'A23',
					key: 'int number $ scene',
					tier: 'attended',
					actions: ['recall-scene-by-number', 'recall-scene-by-name'],
				},
			],
			feedbackClasses: [],
		},
		reporter: createReporter({ write: () => {} }, 10),
		client: {
			node: async () => `$scenes list [${scenes.join(', ')}]`,
			get: async (address: string) => ({ address, args: [{ type: 'i', value: active }] }),
		},
		allow: () => {},
		module: {
			sent,
			host: {
				variables,
				actionDefinitions: {
					'recall-scene-by-number': { options: [{ id: 'sceneId', type: 'number' }] },
					'recall-scene-by-name': { options: [{ id: 'sceneName', type: 'dropdown' }] },
					'save-now': { options: [] },
				},
				placeAction: (actionId: string, options: { sceneId?: number; sceneName?: string }) => ({
					press: async () => {
						if (actionId === 'save-now')
							sent.push({ address: '/$ctl/cfg/$savenow', args: [{ type: 'i', value: 1 }], blocked: false, at: 0 })
						else
							go(
								actionId === 'recall-scene-by-number'
									? Number(options.sceneId)
									: (map.get(String(options.sceneName)) ?? 0),
							)
					},
				}),
				placeFeedback: (_id: string, options: { scene: string }) => ({
					get value() {
						return scenes[active - 1] === options.scene
					},
					remove: () => {},
				}),
				catchUp: async () => {},
				instance: { session: { port }, stateHandler: { state: { sceneNameToIdMap: map } } },
			},
		},
		prompt: async () => 'done',
		waitFor: waitShowing(createReporter({ write: () => {} }, 1), 3000),
	} as unknown as PersonCtx
	return { ctx, sent }
}

const SCENE_STEPS = [
	'A show with two scenes is open',
	'Recall Scene by Number',
	'Recall Scene by Name, back to the active scene',
]

const scenesOf = async (ctx: PersonCtx): Promise<CheckResult[]> =>
	runAttended(
		ctx,
		attendedChecks().filter((c) => SCENE_STEPS.includes(c.name)),
	)

describe('the scene recalls', () => {
	test('by number waits for the variable, which follows after the recall', async () => {
		const { ctx } = desk()
		const results = await scenesOf(ctx)
		expect(results.find((r) => r.actionId === 'recall-scene-by-number')).toMatchObject({
			outcome: 'pass',
			note: 'scene 1 → 2; Active Scene ✓; active_scene_number ✓',
		})
	})

	test('by name waits until the library is quiet, so the console takes its GO, and speaks only for its own row', async () => {
		const { ctx, sent } = desk({ busyMs: 1000 })
		const results = await scenesOf(ctx)
		const [first, second] = sent
		expect(second.at - first.at).toBeGreaterThanOrEqual(1400)
		expect(results.find((r) => r.actionId === 'recall-scene-by-name')).toMatchObject({
			outcome: 'pass',
			key: 'int number $ scene',
			keys: ['int number $ scene'],
			note: expect.stringMatching(
				/^"Opening" → scene 1; the module maps it to 1 and sent \$actionidx 1; quiet after \d+ ms$/,
			),
		})
		expect(results.find((r) => r.actionId === 'recall-scene-by-number')?.keys).toBeUndefined()
	}, 10_000)

	test('by name fails at once when the show holds the name twice', async () => {
		const { ctx, sent } = desk({ scenes: ['Opening', 'Interval', 'Opening'] })
		const results = await scenesOf(ctx)
		expect(results.at(-1)).toMatchObject({
			id: 'Recall Scene by Name, back to the active scene',
			outcome: 'fail',
			note: 'the show holds "Opening" 2 times; a recall by name needs one',
		})
		expect(sent).toHaveLength(1)
	})
})

test('a passed Save records no got', async () => {
	const { ctx } = desk()
	const results = await runAttended(
		ctx,
		attendedChecks().filter((c) => c.name === 'Save'),
	)
	expect(results).toHaveLength(1)
	expect(results[0]).toMatchObject({ id: 'A33', outcome: 'pass' })
	expect(results[0]).not.toHaveProperty('got')
})
