// Only async hooks see handles created inside the module and the Emulator; this is test-only code.
// eslint-disable-next-line n/no-unsupported-features/node-builtins
import { createHook } from 'node:async_hooks'
import { afterEach, expect, it, vi } from 'vitest'
import { InstanceStatus } from '@companion-module/base'
import { startEmulator } from '../../emulator/src/index.ts'
import { startFakeHost, useIntegrationTimers } from './fake-host.ts'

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
})

it('leaves no open sockets or timers once the module and the Emulator stop', async () => {
	const handles = watchHandles()
	try {
		useIntegrationTimers()
		const emulator = await startEmulator()
		const host = await startFakeHost({ consolePort: emulator.port })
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
