import { EventEmitter } from 'events'
import { vi, type Mock } from 'vitest'
import type { ModuleLogger } from '@companion-module/base'
import type { OscMessage } from 'osc'

/** Build an incoming OSC message with typed arguments */
export function oscMsg(address: string, ...values: (number | string)[]): OscMessage {
	return {
		address,
		args: values.map((value) =>
			typeof value === 'string'
				? { type: 's' as const, value }
				: { type: Number.isInteger(value) ? ('i' as const) : ('f' as const), value },
		),
	}
}

export type FakeLogger = ModuleLogger & Record<'debug' | 'info' | 'warn' | 'error', Mock>

export function createLogger(): FakeLogger {
	return { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }
}

/**
 * Stand-in for `osc.UDPPort` that never opens a socket.
 * Tests drive it by emitting 'ready', 'message', 'error' and 'close' themselves.
 */
export class FakeUDPPort extends EventEmitter {
	static instances: FakeUDPPort[] = []

	readonly sent: OscMessage[] = []
	readonly open = vi.fn()
	readonly close = vi.fn()
	readonly send = vi.fn((msg: OscMessage) => {
		this.sent.push(msg)
	})

	constructor(readonly options: Record<string, unknown>) {
		super()
		FakeUDPPort.instances.push(this)
	}

	static last(): FakeUDPPort {
		const port = FakeUDPPort.instances.at(-1)
		if (!port) throw new Error('No UDP port was created')
		return port
	}

	static reset(): void {
		FakeUDPPort.instances = []
	}
}

/** Module shape for `vi.mock('osc', ...)` */
export const oscModuleMock = { default: { UDPPort: FakeUDPPort } }
