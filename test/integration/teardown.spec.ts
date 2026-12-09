// Only async hooks see handles created inside the module and the Emulator; this is test-only code.
// eslint-disable-next-line n/no-unsupported-features/node-builtins
import { createHook } from 'node:async_hooks'
import { afterEach, expect, it, vi } from 'vitest'
import { InstanceStatus } from '@companion-module/base'
import { startEmulator } from '../../emulator/src/index.ts'
import { startFakeHost, useIntegrationTimers } from './fake-host.ts'
import { ConsoleSession } from '../../src/handlers/console-session.ts'
import { WingDeviceDetector, WingDeviceDetectorInstance } from '../../src/handlers/device-detector.ts'
import { captureLogs } from '../../src/__tests__/log-capture.ts'

const logs = captureLogs()

interface Refable {
	hasRef?: () => boolean
}

/**
 * Watches sockets and real timers created while it is enabled. A process-wide snapshot would also
 * count the test runner's own timers, which come and go on their own schedule.
 */
const watchHandles = () => {
	const live = new Map<number, { type: string; resource: Refable }>()
	const hook = createHook({
		init(id, type, _triggerId, resource) {
			if (type === 'UDPWRAP' || type === 'Timeout') live.set(id, { type, resource })
		},
		destroy(id) {
			live.delete(id)
		},
	})
	hook.enable()
	return {
		/** Those still open and keeping the process alive, by kind. */
		open(): Record<string, number> {
			const counts: Record<string, number> = {}
			for (const { type, resource } of live.values()) {
				if (resource.hasRef?.() === false) continue
				counts[type] = (counts[type] ?? 0) + 1
			}
			return counts
		},
		stop: () => hook.disable(),
	}
}

afterEach(() => {
	vi.useRealTimers()
	vi.restoreAllMocks()
})

it('leaves no open sockets or timers once the module and the Emulator stop', async () => {
	const handles = watchHandles()
	try {
		useIntegrationTimers()
		const emulator = await startEmulator()
		const host = await startFakeHost({ consolePort: emulator.port, nativePort: emulator.nativePort })
		await host.until(() => host.status.status === InstanceStatus.Ok)

		await host.stop()
		await emulator.stop()
		vi.useRealTimers()
		await new Promise<void>((resolve) => setImmediate(resolve))

		expect(handles.open()).toEqual({})
	} finally {
		handles.stop()
	}
})

// The Emulator has no per-model FX parameters, so the delay time is seeded into the module's state.
// Fake timers are no handles, so the watcher above cannot see a blink timer left running.
it('stops the FX Tempo blink timer once the module stops (#244)', async () => {
	useIntegrationTimers()
	const emulator = await startEmulator()
	const host = await startFakeHost({ consolePort: emulator.port, nativePort: emulator.nativePort })
	await host.until(() => host.status.status === InstanceStatus.Ok)
	emulator.edit('/fx/1/mdl', 'ST-DL')
	emulator.edit('/fx/1/time', '500')
	const tempo = host.placeFeedback('fx-tempo', { fx: '1' })
	await host.until(() => tempo.value === true)
	await host.advance(200)
	expect(tempo.value).toBe(false)

	await host.stop()
	await emulator.stop()
	const recheck = vi.spyOn(host.instance, 'checkFeedbacksById').mockImplementation(() => {})
	vi.advanceTimersByTime(1000)
	expect(recheck).not.toHaveBeenCalled()
})

it('sends nothing once the module stops in the middle of the variable prefetch', async () => {
	const get = vi.spyOn(ConsoleSession.prototype, 'get')
	useIntegrationTimers()
	const emulator = await startEmulator()
	const chunkWait = 1000
	const host = await startFakeHost({
		consolePort: emulator.port,
		nativePort: emulator.nativePort,
		config: { prefetchVariablesOnStartup: true, startupVariableRequestChunkWait: chunkWait },
	})
	await host.until(() => host.status.status === InstanceStatus.Ok)

	await host.stop()
	await emulator.stop()
	const sentBeforeStop = get.mock.calls.length
	await vi.advanceTimersByTimeAsync(100 * chunkWait)

	expect(get).toHaveBeenCalledTimes(sentBeforeStop)
})

it('processes no message still waiting in the debounce once the module stops', async () => {
	useIntegrationTimers()
	const emulator = await startEmulator()
	const host = await startFakeHost({ consolePort: emulator.port, nativePort: emulator.nativePort })
	await host.until(() => host.status.status === InstanceStatus.Ok)
	const process = vi.spyOn(host.instance.stateHandler!, 'processMessage')

	host.socket.emit('message', { address: '/ch/1/fdr', args: [{ type: 'f', value: -10 }] })
	await host.stop()
	await emulator.stop()
	await vi.advanceTimersByTimeAsync(1000)

	expect(process).not.toHaveBeenCalled()
})

// The device detector is a module-level singleton, so whatever an instance hangs on it outlives the instance.
it('leaves one device detector listener across config saves and none once the module stops', async () => {
	useIntegrationTimers()
	const detector = WingDeviceDetectorInstance as WingDeviceDetector
	const emulator = await startEmulator()
	const host = await startFakeHost({ consolePort: emulator.port, nativePort: emulator.nativePort })
	await host.instance.configUpdated(host.instance.config)
	await host.instance.configUpdated(host.instance.config)
	expect(detector.listenerCount('no-device-detected')).toBe(1)

	await host.stop()
	await emulator.stop()
	detector.emit('no-device-detected')

	expect(detector.listenerCount('no-device-detected')).toBe(0)
	expect(logs.warn).not.toHaveBeenCalled()
})

it('sends no state update or feedback check still waiting in a debounce once the module stops', async () => {
	useIntegrationTimers()
	const emulator = await startEmulator()
	const host = await startFakeHost({
		consolePort: emulator.port,
		nativePort: emulator.nativePort,
		config: { prefetchVariablesOnStartup: false },
	})
	await host.until(() => host.status.status === InstanceStatus.Ok)
	const muted = host.placeFeedback('mute', { sel: '/ch/1', mute: '1' })
	await host.until(() => muted.value === false)
	const mute = (value: number) => host.socket.emit('message', { address: '/ch/1/mute', args: [{ type: 'i', value }] })
	const update = vi.fn()
	host.instance.stateHandler!.on('update', update)
	const check = vi.spyOn(host.instance, 'checkFeedbacks')

	host.instance.stateHandler!.requestUpdate()
	mute(1)
	await host.advance(30)
	check.mockClear()
	mute(0)
	await host.advance(30)
	await host.stop()
	await emulator.stop()
	await vi.advanceTimersByTimeAsync(3000)

	expect(update).not.toHaveBeenCalled()
	expect(check).not.toHaveBeenCalled()
})
