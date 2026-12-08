import net from 'node:net'
import { toNativeValue } from '../../src/native/convert.ts'
import { NodeMap } from '../../src/native/node-map.ts'
import {
	createEngineReader,
	encodeDefinitionRequest,
	encodeNodeSet,
	ENGINE_SELECT,
	ROOT_ID,
	type NodeDefinition,
} from '../../src/native/protocol.ts'

const KEEP_ALIVE_MS = 3000

/**
 * Sets values over the WING native protocol (TCP 2222), as WING Edit does. The console treats such a set as a change
 * at the desk, so the OSC Subscription holder gets the path itself.
 */
export class NativeClient {
	private readonly keepAlive: ReturnType<typeof setInterval>
	private readonly reader = createEngineReader()
	private readonly waiting: { definitions: NodeDefinition[]; done: (definitions: NodeDefinition[]) => void }[] = []
	private readonly map = new NodeMap()
	private readonly known = new Set<number>()
	private queue: Promise<void> = Promise.resolve()

	private constructor(private readonly socket: net.Socket) {
		socket.on('error', () => undefined)
		socket.on('data', (chunk: Buffer) => this.receive(chunk))
		socket.write(Buffer.from(ENGINE_SELECT))
		this.keepAlive = setInterval(() => socket.write(Buffer.from(ENGINE_SELECT)), KEEP_ALIVE_MS)
	}

	static async open(host: string, port = 2222): Promise<NativeClient> {
		const socket = net.createConnection({ host, port })
		await new Promise<void>((resolve, reject) => {
			socket.once('connect', resolve)
			socket.once('error', reject)
		})
		socket.setNoDelay(true)
		return new NativeClient(socket)
	}

	/**
	 * A number is the value in the leaf's units, a text as the console parses it in an OSC set. Sets go out in call order.
	 * @throws for a path the console does not have or a value the leaf cannot take
	 */
	async set(path: string, value: string | number): Promise<void> {
		const sent = this.queue.then(async () => {
			const definition = await this.resolve(path)
			const nativeValue = toNativeValue(definition, { type: 's', value: String(value) })
			if (!nativeValue) throw new Error(`${path} cannot take ${value}`)
			this.socket.write(encodeNodeSet(definition.id, nativeValue))
		})
		this.queue = sent.catch(() => undefined)
		return sent
	}

	close(): void {
		clearInterval(this.keepAlive)
		this.socket.destroy()
	}

	// The leaf's own parent is read again on every set: a model change replaces its children, such as an FX's `time`.
	private async resolve(path: string): Promise<NodeDefinition> {
		const names = path.split('/').filter(Boolean)
		let parent = ROOT_ID
		let at = ''
		for (const [i, name] of names.entries()) {
			if (!this.known.has(parent) || i === names.length - 1) {
				this.map.replaceChildren(parent, await this.define(parent))
				this.known.add(parent)
			}
			at += `/${name}`
			const id = this.map.idOf(at)
			if (id === undefined) throw new Error(`The console has no ${path}`)
			parent = id
		}
		const definition = this.map.definition(at)
		if (!definition || definition.type === 'node') throw new Error(`${path} is not a value`)
		return definition
	}

	private async define(id: number): Promise<NodeDefinition[]> {
		return new Promise((done) => {
			this.waiting.push({ definitions: [], done })
			this.socket.write(encodeDefinitionRequest(id))
		})
	}

	private receive(chunk: Buffer): void {
		for (const message of this.reader.push(chunk)) {
			if (message.kind === 'definition') this.waiting[0]?.definitions.push(message.definition)
			else if (message.kind === 'end') {
				const request = this.waiting.shift()
				request?.done(request.definitions)
			}
		}
	}
}
