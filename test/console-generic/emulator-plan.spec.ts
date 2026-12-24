import type { CompanionOptionValues } from '@companion-module/base'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import { startEmulator, type Emulator } from '../../emulator/src/index.ts'
import { effectOf } from './effects.ts'
import { press } from '../console/console-module.ts'
import { startModule } from './module.ts'
import { buildPlan, type Plan } from './plan.ts'
import { recordInventory } from './record.ts'

let emulator: Emulator
let plan: Plan

beforeAll(async () => {
	emulator = await startEmulator({ model: 'compact', port: 0, nativePort: 0 })
	plan = buildPlan(await recordInventory())
}, 30_000)

afterAll(async () => emulator.stop())

describe.each(['osc', 'native'] as const)('the planned presses over %s', (protocol) => {
	test('set only the representative path of their class', async () => {
		const allowed: string[] = []
		const module = await startModule({
			host: '127.0.0.1',
			consolePort: emulator.port,
			nativePort: emulator.nativePort,
			config: { protocol, meterPort: emulator.nativePort },
			allowSets: allowed,
		})
		try {
			const sets: string[] = []
			for (const proof of plan.classes.filter((c) => c.tier === 'unattended')) {
				allowed.splice(0, allowed.length, proof.path as string)
				const before = module.sent.length
				for (const step of proof.steps)
					await press(module, proof.actionId as string, {
						...step.options,
						...('fadeDuration' in step.options && { fadeDuration: 0 }),
					})
				await module.host.catchUp()
				sets.push(
					...module.sent
						.slice(before)
						.filter((m) => m.args.length > 0 && !m.address.startsWith('/*'))
						.map((m) => m.address),
				)
			}
			expect(module.blocked.map((b) => b.address)).toEqual([])
			expect(sets.length).toBeGreaterThan(0)
			expect(sets.filter((p) => effectOf(p) !== 'set')).toEqual([])
		} finally {
			await module.stop()
		}
	}, 30_000)

	test('the direct presses set only their own paths', async () => {
		const allowed: string[] = []
		const module = await startModule({
			host: '127.0.0.1',
			consolePort: emulator.port,
			nativePort: emulator.nativePort,
			config: { protocol, meterPort: emulator.nativePort },
			allowSets: allowed,
		})
		const instant = (options: CompanionOptionValues): CompanionOptionValues => ({
			...options,
			...('fadeDuration' in options && { fadeDuration: 0 }),
		})
		try {
			for (const d of plan.direct) {
				allowed.splice(0, allowed.length, ...d.paths)
				if (d.partner) await press(module, d.partner.actionId, instant(d.partner.options))
				await press(module, d.actionId, instant(d.candidates[0].options))
				if (d.toggle) await press(module, d.actionId, d.toggle)
				await module.host.catchUp()
			}
			expect(module.blocked.map((b) => b.address)).toEqual([])
			const sets = module.sent.filter((m) => m.args.length > 0 && !m.address.startsWith('/*')).map((m) => m.address)
			expect(sets.filter((p) => effectOf(p) !== 'set')).toEqual([])
		} finally {
			await module.stop()
		}
	}, 30_000)
})
