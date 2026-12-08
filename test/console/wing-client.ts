import osc, { type OscMessage } from 'osc'
import { assertSandboxed } from './sandbox.ts'

export type OscArg = { type: 'i' | 'f' | 's'; value: number | string }

export interface Reply {
	address: string
	args: OscArg[]
}

export interface GetOptions {
	timeout?: number
	retries?: number
}

/**
 * A second OSC client next to the module, for snapshots and read-back. It never sends `/*S`, so it never takes the
 * module's Subscription; the console answers its gets on its own port only.
 */
export class WingClient {
	private readonly port: osc.UDPPort
	private readonly waiting = new Map<string, ((reply: Reply) => void)[]>()
	private readonly listeners = new Set<(reply: Reply) => void>()

	private constructor(port: osc.UDPPort) {
		this.port = port
		port.on('message', (message: OscMessage) => {
			const reply = { address: message.address, args: (message.args ?? []) as OscArg[] }
			for (const listener of this.listeners) listener(reply)
			const queue = this.waiting.get(reply.address)
			const next = queue?.shift()
			if (queue && queue.length === 0) this.waiting.delete(reply.address)
			next?.(reply)
		})
	}

	static async open(host: string, consolePort = 2223): Promise<WingClient> {
		const port = new osc.UDPPort({
			localAddress: '0.0.0.0',
			localPort: 0,
			remoteAddress: host,
			remotePort: consolePort,
			metadata: true,
		})
		await new Promise<void>((resolve, reject) => {
			port.once('ready', () => resolve())
			port.once('error', reject)
			port.open()
		})
		return new WingClient(port)
	}

	/** @returns the unsubscribe function */
	listen(listener: (reply: Reply) => void): () => void {
		this.listeners.add(listener)
		return () => this.listeners.delete(listener)
	}

	sendRaw(address: string, args: OscArg[] = []): void {
		this.port.send({ address, args } as OscMessage)
	}

	/** Throws for a path outside the Sandbox. The console sends no answer to a set. */
	set(address: string, arg: OscArg): void {
		assertSandboxed(address, [arg])
		this.sendRaw(address, [arg])
	}

	/**
	 * @param options.replyAddress where the answer comes back, if not on `address`: `/*` for `/?` and node sets
	 * @throws when no answer arrives after all retries
	 */
	async request(
		address: string,
		args: OscArg[] = [],
		options: GetOptions & { replyAddress?: string } = {},
	): Promise<Reply> {
		const timeout = options.timeout ?? 400
		const retries = options.retries ?? 3
		const replyAddress = options.replyAddress ?? address
		for (let attempt = 0; attempt <= retries; attempt++) {
			const reply = await new Promise<Reply | undefined>((resolve) => {
				const done = (r: Reply | undefined): void => {
					clearTimeout(timer)
					resolve(r)
				}
				const queue = this.waiting.get(replyAddress) ?? []
				queue.push(done)
				this.waiting.set(replyAddress, queue)
				const timer = setTimeout(() => {
					const q = this.waiting.get(replyAddress)
					const index = q?.indexOf(done) ?? -1
					if (q && index >= 0) q.splice(index, 1)
					if (q?.length === 0) this.waiting.delete(replyAddress)
					resolve(undefined)
				}, timeout)
				this.sendRaw(address, args)
			})
			if (reply) return reply
		}
		throw new Error(`No answer from the console for ${address} after ${retries + 1} tries`)
	}

	async get(address: string, options?: GetOptions): Promise<Reply> {
		return this.request(address, [], options)
	}

	/** `*` gives the node's saved data, `#` each child with its value and range. */
	async node(address: string, kind: '*' | '?' | '#', options?: GetOptions): Promise<string> {
		const reply = await this.request(address, [{ type: 's', value: kind }], options)
		return String(reply.args[0]?.value ?? '')
	}

	/** Gets in parallel batches; a path with no answer maps to undefined. */
	async getMany(addresses: readonly string[], batch = 20): Promise<Map<string, Reply | undefined>> {
		const result = new Map<string, Reply | undefined>()
		for (let i = 0; i < addresses.length; i += batch) {
			const slice = addresses.slice(i, i + batch)
			const replies = await Promise.all(slice.map(async (a) => this.get(a).catch(() => undefined)))
			slice.forEach((a, n) => result.set(a, replies[n]))
		}
		return result
	}

	async close(): Promise<void> {
		this.port.close()
	}
}

export function text(reply: Reply | undefined): string | undefined {
	const first = reply?.args[0]
	return first === undefined ? undefined : String(first.value)
}

/** The value in the parameter's own units: the third argument of a `,sff` or `,sfi` answer. */
export function numeric(reply: Reply | undefined): number | undefined {
	const third = reply?.args[2]
	if (third !== undefined && typeof third.value === 'number') return third.value
	return undefined
}
