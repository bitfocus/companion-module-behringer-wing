import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { startEmulator, type Emulator } from '../../emulator/src/index.ts'
import { runLive, type RunOptions } from '../src/run.ts'
import { openSnapshotStore } from '../src/snapshot.ts'
import { DEFAULT_SANDBOX } from '../src/sandbox.ts'

describe('a Live Run against an Emulator', () => {
	let target: Emulator

	beforeEach(async () => {
		target = await startEmulator({ model: 'compact' })
	})
	afterEach(async () => {
		await target.stop()
	})

	const options = (overrides: Partial<RunOptions> = {}): RunOptions => ({
		target: { host: '127.0.0.1', port: target.port },
		model: 'compact',
		sandbox: DEFAULT_SANDBOX,
		selection: {},
		setPaceMs: 5,
		...overrides,
	})

	it('passes Set, Adjust/Undo and Store/Restore cases and leaves the console as it was', async () => {
		target.edit('/ch/40/fdr', '-6.0')
		const before = target.state()
		const result = await runLive(
			options({ selection: { only: ['set-fader', 'set-mute', 'fader-delta', 'store-fader', 'set-name'] } }),
		)
		expect(result.cases.map((c) => [c.id, c.status])).toEqual([
			['set-name', 'pass'],
			['set-mute', 'pass'],
			['set-fader', 'pass'],
			['store-fader', 'pass'],
			['fader-delta', 'pass'],
		])
		expect(result.cases.find((c) => c.id === 'set-mute')?.feedback).toBe('followed')
		expect(result.restore).toEqual({ ok: true, failed: [] })
		expect(target.state()).toEqual(before)
	})

	it('fails a case when the console reads back something else', async () => {
		const stop = target.onLog((entry) => {
			if (entry.direction === 'in' && entry.address === '/ch/40/fdr' && entry.args.length > 0) {
				setTimeout(() => target.edit('/ch/40/fdr', '-20.0'), 0)
			}
		})
		const result = await runLive(options({ selection: { only: ['set-fader'] } }))
		stop()
		const failed = result.cases[0]
		expect(failed.status).toBe('fail')
		expect(failed.checks).toContainEqual(
			expect.objectContaining({ path: '/ch/40/fdr', expected: '3.7', actual: '-20.0', ok: false }),
		)
	})

	it('restores what it changed when stopped early', async () => {
		const before = target.state()
		const controller = new AbortController()
		const result = await runLive(
			options({
				selection: { only: ['set-mute', 'set-fader', 'set-name'] },
				signal: controller.signal,
				onCase: () => controller.abort(),
			}),
		)
		expect(result.aborted).toBe(true)
		expect(result.cases).toHaveLength(1)
		expect(result.restore.ok).toBe(true)
		expect(target.state()).toEqual(before)
	})

	it('keeps the snapshot on disk while it runs and clears it once restored', async () => {
		const store = openSnapshotStore(mkdtempSync(join(tmpdir(), 'live-run-')))
		let pendingDuringRun = false
		await runLive(
			options({
				selection: { only: ['set-mute'] },
				snapshots: store,
				onCase: () => (pendingDuringRun = !!store.pending()),
			}),
		)
		expect(pendingDuringRun).toBe(true)
		expect(store.pending()).toBeUndefined()
	})

	it('refuses to start while an earlier snapshot is not restored', async () => {
		const store = openSnapshotStore(mkdtempSync(join(tmpdir(), 'live-run-')))
		store.save({ host: '127.0.0.1', port: target.port, takenAt: 'earlier', readings: [] })
		target.clearLog()
		await expect(runLive(options({ snapshots: store }))).rejects.toThrow(/--restore/)
		expect(target.log.filter((e) => e.direction === 'in')).toEqual([])
	})

	it('reports a case the Emulator cannot check as unverified and leaves it unpressed', async () => {
		const result = await runLive(options({ selection: { only: ['set-eq-band'] } }))
		expect(result.cases[0]).toMatchObject({ status: 'unverified', reason: expect.stringMatching(/Emulator/) })
		expect(target.log.some((e) => e.direction === 'in' && e.address.startsWith('/ch/40/eq/1'))).toBe(false)
	})
})
