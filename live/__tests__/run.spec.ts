import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { startEmulator, type Emulator } from '../../emulator/src/index.ts'
import { runLive, toggleProblem, type RunOptions } from '../src/run.ts'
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

	it('finishes a case once its read-back and feedback match, without fixed waits', async () => {
		const result = await runLive(options({ selection: { only: ['set-mute', 'set-mute#toggle'] } }))
		expect(result.cases.map((c) => [c.id, c.status, c.feedback])).toEqual([
			['set-mute', 'pass', 'followed'],
			['set-mute#toggle', 'pass', undefined],
		])
		// Before, the settle, feedback and pacing waits added up to about 1.25 s per case.
		for (const c of result.cases) expect(c.durationMs).toBeLessThan(300)
	})

	it('passes a Toggle case that flips the value and flips it back', async () => {
		target.edit('/ch/40/mute', '0')
		const result = await runLive(options({ selection: { only: ['set-mute#toggle'] } }))
		expect(result.cases[0]).toMatchObject({ id: 'set-mute#toggle', status: 'pass' })
		expect(result.cases[0].checks.map((c) => [c.step, c.path, c.expected, c.actual])).toEqual([
			['set-mute', '/ch/40/mute', '1', '1'],
			['set-mute', '/ch/40/mute', '0', '0'],
			['set-mute', '/ch/40/mute', '1', '1'],
		])
	})

	it('passes the cases of the other Sandbox strips and sends', async () => {
		const result = await runLive(
			options({ selection: { only: ['set-fader@dca', 'set-mute@main', 'set-send-fader@main:mtx'] } }),
		)
		expect(result.cases.map((c) => [c.id, c.status])).toEqual([
			['set-mute@main', 'pass'],
			['set-fader@dca', 'pass'],
			['set-send-fader@main:mtx', 'pass'],
		])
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

	it('fails a case whose press changes another Sandbox leaf on the console, and puts that leaf back', async () => {
		const before = target.state()
		const stop = target.onLog((entry) => {
			if (entry.direction === 'in' && entry.address === '/ch/40/fdr' && entry.args.length > 0) {
				setTimeout(() => target.edit('/bus/16/send/MX8/lvl', '-20.0'), 0)
			}
		})
		const result = await runLive(options({ selection: { only: ['set-fader', 'set-mute'] } }))
		stop()
		const [mute, fader] = result.cases
		expect(mute).toMatchObject({ id: 'set-mute', status: 'pass' })
		expect(fader).toMatchObject({
			id: 'set-fader',
			status: 'fail',
			reason: expect.stringMatching(/side effect \(console\)/),
		})
		expect(fader.sideEffects).toEqual({
			module: [],
			console: [{ path: '/bus/16/send/MX8/lvl', before: '0.0', after: '-20.0' }],
		})
		expect(fader.leftover).toBeUndefined()
		expect(result.restore.ok).toBe(true)
		expect(target.state()).toEqual(before)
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

describe('toggleProblem', () => {
	const values = (mute: string): Map<string, string> => new Map([['/ch/40/mute', mute]])

	it('accepts a Toggle that flips and flips back', () => {
		expect(toggleProblem([values('1'), values('0'), values('1')])).toBeUndefined()
	})

	it('names a Toggle that changed nothing or did not come back', () => {
		expect(toggleProblem([values('1'), values('1'), values('1')])).toMatch(/first Toggle changed nothing/)
		expect(toggleProblem([values('1'), values('0'), values('0')])).toMatch(/second Toggle/)
	})
})
