import { InstanceStatus } from '@companion-module/base'
import type { MetaArgument, OscMessage } from 'osc'
import type { WingConfig } from '../../src/config.ts'
import { WingModel } from '../../src/models/types.ts'
import { NativePort } from '../../src/native/native-port.ts'
import { normalize, type ConsoleModule, type SentMessage } from '../console/console-module.ts'
import { startFakeHost } from '../integration/fake-host.ts'
import type { OscArg } from '../console/wing-client.ts'

const NODE_REQUESTS = new Set(['*', '?', '#'])

export function isSet(args: readonly { type: string; value: unknown }[]): boolean {
	if (args.length === 0) return false
	return !(args.length === 1 && args[0].type === 's' && NODE_REQUESTS.has(String(args[0].value)))
}

export interface ModuleOptions {
	host: string
	consolePort: number
	nativePort: number
	config?: Partial<WingConfig>
	/** The addresses the module may set now, read on every send; any other set is blocked. */
	allowSets: readonly string[]
	refuse?: (address: string) => boolean
}

const DETECTOR_NOTE = 'The device detector was not able to detect a console'

/**
 * A fresh module instance on the console, as Companion would run it. It may set only what `allowSets` holds at the
 * moment it sends; everything else it sends as a set is recorded as blocked and never leaves.
 */
export async function startModule(options: ModuleOptions): Promise<ConsoleModule> {
	const { host, consolePort, nativePort, config = {}, allowSets, refuse = () => false } = options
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
			isSet(args) && !address.startsWith('/*') && address !== '/?' && (refuse(address) || !allowSets.includes(address))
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
