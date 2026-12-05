import osc from 'osc'

export interface Reading {
	path: string
	/** The console's ascii text, the first argument of every Get reply. */
	ascii: string
	args: osc.MetaArgument[]
}

export interface OscClientOptions {
	host: string
	port: number
	timeoutMs?: number
	retries?: number
	/** Wait after each Set. The rate a console takes Sets at is not confirmed, so they go out paced. */
	setPaceMs?: number
}

export interface OscClient {
	/** Throws when no reply arrives after the retries. */
	get(path: string): Promise<Reading>
	/** A path with no reply is left out of the result. */
	getMany(paths: string[], window?: number): Promise<Map<string, Reading>>
	nodeData(path: string, retries?: number): Promise<string | undefined>
	set(path: string, arg: osc.MetaArgument): Promise<void>
	/** Sets the path back to a reading and checks it with a Get; true when the ascii text matches again. */
	restore(reading: Reading): Promise<boolean>
	/** The `/?` reply, such as `WING,192.168.1.10,name,wing-compact,serial,3.1.1`. */
	identity(): Promise<string>
	close(): Promise<void>
}

/**
 * A second OSC client beside the module. It only Gets and Sets: it never sends `/*S`, `/*s` or `/*b`, which would take
 * the single Subscription from the module and make the tool a Rival.
 */
export async function openOscClient(options: OscClientOptions): Promise<OscClient> {
	const timeoutMs = options.timeoutMs ?? 300
	const retries = options.retries ?? 3
	const setPaceMs = options.setPaceMs ?? 50
	const port = new osc.UDPPort({
		localAddress: '0.0.0.0',
		localPort: 0,
		remoteAddress: options.host,
		remotePort: options.port,
		metadata: true,
	})
	const waiting = new Map<string, (args: osc.MetaArgument[]) => void>()
	port.on('message', (message: osc.OscMessage) => {
		const resolve = waiting.get(message.address)
		if (resolve) {
			waiting.delete(message.address)
			resolve(message.args as osc.MetaArgument[])
		}
	})
	await new Promise<void>((resolve, reject) => {
		port.once('ready', () => resolve())
		port.once('error', reject)
		port.open()
	})
	port.on('error', () => {})

	// One Get at a time: replies carry only the path, so two Gets in flight for one path could not be told apart.
	let queue: Promise<unknown> = Promise.resolve()
	const serial = async <T>(work: () => Promise<T>): Promise<T> => {
		const next = queue.then(work, work)
		queue = next.catch(() => {})
		return next
	}

	// The console answers `/?` on `/*`.
	const ask = async (
		path: string,
		replyAddress = path,
		message: osc.MetaArgument[] = [],
		tries = retries,
	): Promise<osc.MetaArgument[]> => {
		for (let attempt = 0; attempt <= tries; attempt++) {
			const reply = new Promise<osc.MetaArgument[] | undefined>((resolve) => {
				const timer = setTimeout(() => {
					waiting.delete(replyAddress)
					resolve(undefined)
				}, timeoutMs)
				waiting.set(replyAddress, (args) => {
					clearTimeout(timer)
					resolve(args)
				})
			})
			port.send({ address: path, args: message })
			const args = await reply
			if (args) return args
		}
		throw new Error(`No reply for ${path} after ${tries + 1} tries`)
	}

	const get = async (path: string): Promise<Reading> =>
		serial(async () => {
			const args = await ask(path)
			return { path, ascii: String(args[0]?.value ?? ''), args }
		})

	const getMany = async (paths: string[], window = 8): Promise<Map<string, Reading>> =>
		serial(async () => {
			const pending = [...new Set(paths)]
			const found = new Map<string, Reading>()
			const worker = async (): Promise<void> => {
				for (let path = pending.shift(); path !== undefined; path = pending.shift()) {
					const args = await ask(path).catch(() => undefined)
					if (args) found.set(path, { path, ascii: String(args[0]?.value ?? ''), args })
				}
			}
			await Promise.all(Array.from({ length: Math.min(window, pending.length) }, worker))
			return new Map(paths.filter((p) => found.has(p)).map((p) => [p, found.get(p)!]))
		})

	const nodeData = async (path: string, tries = retries): Promise<string | undefined> =>
		serial(async () => {
			const args = await ask(path, path, [{ type: 's', value: '*' }], tries).catch(() => undefined)
			return args?.length === 1 && args[0].type === 's' ? String(args[0].value) : undefined
		})

	const set = async (path: string, arg: osc.MetaArgument): Promise<void> => {
		port.send({ address: path, args: [arg] })
		await new Promise((resolve) => setTimeout(resolve, setPaceMs))
	}

	/**
	 * A number goes back as the Get's third argument, in Set terms. A few ints read one off from their Set, so when that
	 * does not match, the ascii text, which is in Set terms for them, goes out instead.
	 */
	const restore = async (reading: Reading): Promise<boolean> => {
		const native = reading.args[2]
		const attempts: osc.MetaArgument[] = native ? [native, { type: 's', value: reading.ascii }] : [reading.args[0]]
		for (const arg of attempts) {
			await set(reading.path, arg)
			const now = await get(reading.path).catch(() => undefined)
			if (now?.ascii === reading.ascii) return true
		}
		return false
	}

	return {
		get,
		getMany,
		nodeData,
		set,
		restore,
		identity: async () => serial(async () => String((await ask('/?', '/*'))[0]?.value ?? '')),
		close: async () => {
			port.close()
		},
	}
}
