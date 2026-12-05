import { vi } from 'vitest'
import { startModuleHost, type ModuleHost, type ModuleHostOptions } from '../harness/module-host.ts'

export type { HostStatus, LogLine, PlacedAction, PlacedFeedback, UntilOptions } from '../harness/module-host.ts'
export type FakeHost = ModuleHost
export type FakeHostOptions = Omit<ModuleHostOptions, 'passTime'>

/**
 * Fakes the timers the module and the Emulator use, but leaves the event loop's own hooks
 * (`setImmediate`, `nextTick`, microtasks) real, so UDP traffic still flows while fake time stands still.
 */
export function useIntegrationTimers(): void {
	vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] })
}

/** The module host on fake time: `until` and `advance` move the fake clock. */
export async function startFakeHost(options: FakeHostOptions): Promise<FakeHost> {
	return startModuleHost({
		...options,
		passTime: async (ms) => {
			await vi.advanceTimersByTimeAsync(ms)
		},
	})
}
