import { InstanceStatus, type CompanionOptionValues } from '@companion-module/base'
import type { MetaArgument, OscMessage } from 'osc'
import { startFakeHost, type FakeHost } from '../integration/fake-host.ts'
import { NativePort } from '../../src/native/native-port.ts'
import type { WingConfig } from '../../src/config.ts'
import { WingModel } from '../../src/models/types.ts'
import { isAllowed, isSet } from './sandbox.ts'
import type { OscArg } from './wing-client.ts'

export interface SentMessage {
	address: string
	args: OscArg[]
	blocked: boolean
}

export interface ConsoleModule {
	readonly host: FakeHost
	/** What the module sent since it started, gets included. */
	readonly sent: readonly SentMessage[]
	readonly blocked: readonly SentMessage[]
	/** The latest message the module received on each address, events and get answers alike. */
	received(address: string): OscArg[] | undefined
	/** Warnings and errors in the module log, without the device detector's note about other interfaces. */
	problems(): string[]
	/** Places the action, waits for its subscribe gets, then presses it. A single value for a multidropdown is wrapped in a list. */
	press(actionId: string, options: CompanionOptionValues): Promise<unknown>
	/** Sends `/*S` now, to take the Subscription back from another holder such as a running Companion. Does nothing in native mode, which holds no Subscription. */
	renewSubscription(): void
	stop(): Promise<void>
}

export interface ConsoleModuleOptions {
	config?: Partial<WingConfig>
	consolePort?: number
	nativePort?: number
	/** When given, the module may set only these addresses, even inside the Sandbox. */
	allowSets?: readonly string[]
}

const DETECTOR_NOTE = 'The device detector was not able to detect a console'

export function normalize(host: FakeHost, actionId: string, options: CompanionOptionValues): CompanionOptionValues {
	const definition = host.actionDefinitions[actionId]
	if (!definition) throw new Error(`The module defines no action ${actionId}`)
	const fields = new Map(definition.options.map((f) => [f.id, f]))
	const unknown = Object.keys(options).filter((id) => !fields.has(id))
	if (unknown.length > 0) throw new Error(`Action ${actionId} has no option ${unknown.join(', ')}`)
	const result: CompanionOptionValues = {}
	for (const [id, value] of Object.entries(options)) {
		result[id] = fields.get(id)?.type === 'multidropdown' && !Array.isArray(value) ? [value as string] : value
	}
	return result
}

/** Places the action and presses it at once; the module's subscribe reads go out before the press, in order. */
export async function press(module: ConsoleModule, actionId: string, options: CompanionOptionValues): Promise<void> {
	const placed = module.host.placeAction(actionId, normalize(module.host, actionId, options))
	await module.host.catchUp()
	await placed.press()
}

/**
 * A fresh module instance on the console, as Companion would run it, with every set it sends checked against
 * the Sandbox. Prefetch is off unless asked for, so startup sends only the requests the module needs to run.
 */
export async function startConsoleModule(host: string, options: ConsoleModuleOptions = {}): Promise<ConsoleModule> {
	const { config = {}, consolePort = 2223, nativePort, allowSets } = options
	const sent: SentMessage[] = []
	let stopped: Promise<void> | undefined
	const fake = await startFakeHost({
		consolePort,
		nativePort,
		config: { host, model: WingModel.Compact, prefetchVariablesOnStartup: false, ...config },
	})
	const port = fake.socket as unknown as { send: (message: OscMessage) => void }
	const send = port.send.bind(port)
	const guard = (address: string, args: OscArg[]): boolean => {
		const blocked =
			!isAllowed(address, args) ||
			(allowSets !== undefined && isSet(args) && !address.startsWith('/*') && !allowSets.includes(address))
		sent.push({ address, args, blocked })
		return !blocked
	}
	let sending = false
	port.send = (message: OscMessage): void => {
		const args = (Array.isArray(message.args) ? message.args : message.args ? [message.args] : []) as OscArg[]
		if (!guard(message.address, args)) return
		sending = true
		try {
			send(message)
		} finally {
			sending = false
		}
	}
	// A paste writes a node's leaves natively without a send, so the guard checks it as one node set.
	if (port instanceof NativePort) {
		const paste = port.paste.bind(port)
		port.paste = (path, leaves): void => {
			const data = leaves.map((l) => `${l.name}=${'text' in l ? l.text : 'value' in l.value ? l.value.value : ''}`)
			if (sending || guard(path, [{ type: 's', value: data.join(',') }])) paste(path, leaves)
		}
	}
	// The native walk of the console's tree comes before Ok and takes a few seconds.
	await fake.until(() => fake.status.status === InstanceStatus.Ok, { timeout: 30_000 })

	const received = new Map<string, OscArg[]>()
	let listening: unknown
	// A reconnect opens a new socket, so the listener moves along with it.
	const listen = (): void => {
		const socket = fake.instance.session?.port as unknown as { on: (e: string, l: (m: OscMessage) => void) => void }
		if (!socket || socket === listening) return
		listening = socket
		socket.on('message', (message) => {
			received.set(message.address, (message.args ?? []) as OscArg[])
		})
	}
	listen()
	const native = (): NativePort | undefined => {
		const current = fake.instance.session?.port
		return current instanceof NativePort ? current : undefined
	}

	return {
		host: fake,
		sent,
		received: (address) => {
			listen()
			// A native connection gets no event for the values it read at connect; the Console Mirror holds them.
			const mirrored = native()?.oscValue(address)
			return mirrored
				? mirrored.filter((arg): arg is Exclude<MetaArgument, { type: 'b' }> => arg.type !== 'b')
				: received.get(address)
		},
		get blocked() {
			return sent.filter((m) => m.blocked)
		},
		problems: () =>
			fake.logs
				.filter((l) => (l.level === 'warn' || l.level === 'error') && !l.message.startsWith(DETECTOR_NOTE))
				.map((l) => `${l.level}: ${l.message}`),
		press: async (actionId, options) => {
			const placed = fake.placeAction(actionId, normalize(fake, actionId, options))
			// Placing runs the subscribe hook, whose gets fill the cache that Adjust, Undo and Toggle start from.
			await fake.advance(250)
			return placed.press()
		},
		renewSubscription: () => {
			if (native()) return
			;(fake.socket as unknown as { send: (message: OscMessage) => void }).send({ address: '/*S', args: [] })
		},
		stop: async () => {
			stopped ??= fake.stop()
			return stopped
		},
	}
}
