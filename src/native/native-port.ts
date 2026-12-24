import { EventEmitter } from 'node:events'
import net from 'node:net'
import type { MetaArgument, OscMessage } from 'osc'
import { createModuleLogger } from '@companion-module/base'
import type { SessionPort } from '../handlers/console-session.js'
import type { MeterLink } from '../handlers/meter-handler.js'
import { ConsoleMirror } from './console-mirror.js'
import { toNativeValue, toOscArg, toOscArgs, type NativeValue } from './convert.js'
import { hex } from './node-definition.js'
import { NodeMap, walkNodeMap } from './node-map.js'
import {
	ROOT_ID,
	createEngineReader,
	encodeDefinitionRequest,
	encodeNameRead,
	encodeNodeRead,
	encodeNodeSet,
	encodeRootRead,
	ENGINE_SELECT,
	type EngineMessage,
	type EngineReader,
	type NodeDefinition,
	type NodeType,
} from './protocol.js'

const logger = createModuleLogger('Native')

const CONNECT_TIMEOUT_MS = 3_000
const WALK_TIMEOUT_MS = 30_000
const FILL_TIMEOUT_MS = 10_000
const COPY_TIMEOUT_MS = 2_000
const FIRST_BACKOFF_MS = 1_000
const MAX_BACKOFF_MS = 10_000

const PROBE_ADDRESS = '/?'
const PROBE_PATH = '/$ctl/$stat/selidx'
const FIRMWARE_PATH = '/$syscfg/$firmware'
const SERIAL_PATH = '/$syscfg/$serial'

const cachedMaps = new Map<string, NodeMap>()

interface NamedText {
	id: number
	text: string
}

interface CacheKey {
	text: string
	firmware: NamedText
	serial: NamedText
}

const identifies = (map: NodeMap, key: CacheKey): boolean =>
	map.idOf(FIRMWARE_PATH) === key.firmware.id && map.idOf(SERIAL_PATH) === key.serial.id

// The console snaps a float to its steps and tells the setter nothing, so these are read back after a plain set.
const SNAPPED_TYPES: ReadonlySet<NodeType> = new Set(['linf', 'logf', 'fdr', 'fenum'])

/** Replies come in request order, so the oldest pending request owns the next end token. */
interface Pending {
	definitions?: NodeDefinition[]
	done?: (definitions: NodeDefinition[]) => void
	values?: [number, MetaArgument][]
	/** Own sets sent while this request was pending: its reply holds the values from before them. */
	sets?: (() => void)[]
	waiters?: (() => void)[]
}

const ARG_TYPE: Record<NodeType, MetaArgument['type'] | undefined> = {
	node: undefined,
	linf: 'f',
	logf: 'f',
	fdr: 'f',
	fenum: 'f',
	int: 'i',
	enum: 's',
	string: 's',
}

const MODEL_SELECTOR = /\/(?:mdl|bu\/mode)$/
const SEND_NODE = /^\/(?:ch|aux)\/\d+\/send\/[^/]+$/
const INPUT_GROUP = /^(.*\/in)\/conn\/grp$/

function nodeFollowing(path: string): string | undefined {
	if (MODEL_SELECTOR.test(path)) return path.slice(0, path.lastIndexOf('/'))
	const input = INPUT_GROUP.exec(path)
	return input ? `${input[1]}/set` : undefined
}

/** A Model Slot is matched by its index, since its name follows the model. */
export interface CopiedLeaf {
	name: string
	index: number
	value: NativeValue
}

type LeafSet = CopiedLeaf | { name: string; index: 0; text: string }

const leavesOfText = (text: string): LeafSet[] =>
	text
		.split(',')
		.filter((entry) => entry.includes('='))
		.map((entry) => ({
			name: entry.slice(0, entry.indexOf('=')).trim(),
			index: 0,
			text: entry.slice(entry.indexOf('=') + 1),
		}))

function leafPaths(map: NodeMap, node: number): string[] {
	return map.childrenOf(node).flatMap((id) => {
		if (map.definitionOf(id)?.type === 'node') return leafPaths(map, id)
		const path = map.pathOf(id)
		return path === undefined ? [] : [path]
	})
}

const isSetValue = (value: MetaArgument): value is MetaArgument & NativeValue =>
	value.type === 'i' || value.type === 'f' || value.type === 's'

/**
 * The console does not echo a plain set, so an int, enum or string set updates the Console Mirror at once and a float
 * set is read back for the value the console snapped to. The probe `/?` reads a fixed node, whose answer also comes
 * back on `/?`, so Liveness keeps working and the connection never idles.
 */
export class NativePort extends EventEmitter implements SessionPort, MeterLink {
	private socket: net.Socket | undefined
	private reader: EngineReader = createEngineReader()
	private nodeMap: NodeMap | undefined
	private consoleMirror: ConsoleMirror | undefined
	private filled = false
	private strays = 0
	private lastError: string | undefined
	private pending: Pending[] = []
	private connectTimer: NodeJS.Timeout | undefined
	private retryTimer: NodeJS.Timeout | undefined
	private backoff = FIRST_BACKOFF_MS
	private closed = false
	private lost = false
	private readonly warned = new Set<string>()
	private connected = false
	private refreshing = new Map<number, number>()
	private walking = false
	private settled = new Set<number>()

	constructor(
		private readonly host: string,
		private readonly port: number,
	) {
		super()
	}

	get map(): NodeMap | undefined {
		return this.nodeMap
	}

	get mirror(): ConsoleMirror | undefined {
		return this.consoleMirror
	}

	oscValue(path: string): MetaArgument[] | undefined {
		const value = this.filled ? this.consoleMirror?.get(path) : undefined
		const definition = this.nodeMap?.definition(path)
		return value && definition ? toOscArgs(definition, value) : undefined
	}

	get remoteAddress(): string | undefined {
		return this.connected ? this.socket?.remoteAddress : undefined
	}

	write(frame: Buffer): boolean {
		if (!this.connected) return false
		this.socket?.write(frame)
		return true
	}

	open(): void {
		this.connect()
	}

	send(msg: OscMessage): void {
		const args = msg.args === undefined ? [] : Array.isArray(msg.args) ? msg.args : [msg.args]
		const path = msg.address === PROBE_ADDRESS && args.length === 0 ? PROBE_PATH : msg.address
		if (!this.nodeMap || !this.socket || this.socket.connecting) return
		const definition = this.nodeMap.definition(path)
		if (definition === undefined) {
			this.warnOnce(path, `Not sending ${path}: the console has no such node`)
			return
		}
		const { id } = definition
		const arg = (args as MetaArgument[])[0]
		if (arg === undefined) {
			this.request(encodeNodeRead(id), {})
			return
		}
		if (definition.type === 'node') {
			if (arg.type === 's' && arg.value === '?') this.list(path, id)
			else if (arg.type === 's' && arg.value.includes('=')) this.paste(path, leavesOfText(arg.value))
			return
		}
		if (this.readOnly(definition)) {
			this.warnOnce(path, `Not sending a set on ${path}: the console's node is read-only`)
			return
		}
		const value = toNativeValue(definition, arg)
		if (value === undefined) {
			this.warnOnce(path, `Not sending a set on ${path}: ${JSON.stringify(arg.value)} is no ${definition.type} value`)
			return
		}
		this.socket.write(encodeNodeSet(id, value))
		if (value.type === 'click') return
		if (SNAPPED_TYPES.has(definition.type)) {
			this.request(encodeNodeRead(id), {})
			return
		}
		this.applyOwnSet(id, value)
	}

	/** Like `oscValue`, and warns once for a path the console does not have. */
	read(path: string): MetaArgument[] | undefined {
		if (this.filled && this.nodeMap?.definition(path) === undefined) {
			this.warnOnce(path, `Not reading ${path}: the console has no such node`)
		}
		return this.oscValue(path)
	}

	/** @returns undefined for a node the console lacks, or when it does not answer in time */
	async copy(path: string): Promise<CopiedLeaf[] | undefined> {
		const node = this.filled ? this.nodeMap?.idOf(path) : undefined
		if (node === undefined) {
			if (this.filled) this.warnOnce(path, `Not copying ${path}: the console has no such node`)
			return undefined
		}
		return new Promise((resolve) => {
			const timer = setTimeout(() => resolve(undefined), COPY_TIMEOUT_MS)
			const pending: Pending = { values: [] }
			pending.done = () => {
				clearTimeout(timer)
				resolve(this.copiedLeaves(node, pending.values ?? []))
			}
			this.request(encodeNodeRead(node), pending)
		})
	}

	/**
	 * Sets the model of `path` first and the other leaves once the new model's definitions are in, as a slot keeps its
	 * id across models but not its name, type or range. Without a model, every leaf goes in one write.
	 */
	paste(path: string, leaves: readonly LeafSet[]): void {
		const node = this.nodeMap?.idOf(path)
		if (node === undefined) {
			this.warnOnce(path, `Not pasting to ${path}: the console has no such node`)
			return
		}
		const model = leaves.filter((leaf) => leaf.name === 'mdl')
		const rest = leaves.filter((leaf) => leaf.name !== 'mdl')
		const missing = model.length > 0 ? [...this.setLeaves(node, model), ...rest] : this.setLeaves(node, rest)
		if (missing.length === 0) return
		this.request(encodeDefinitionRequest(node), {
			definitions: [],
			done: (definitions) => {
				this.replaceChildren(node, definitions)
				const left = this.setLeaves(node, missing)
				if (left.length > 0) logger.warn(`Pasting to ${path}: the console has no ${left.map((l) => l.name).join(', ')}`)
			},
		})
	}

	/** Resolves once the replies to every request sent so far are in, or at once when the connection drops. */
	async whenAnswered(): Promise<void> {
		const last = this.pending.at(-1)
		if (!last) return
		return new Promise((resolve) => (last.waiters ??= []).push(resolve))
	}

	/** Reads every value again, for the changes a silent console may not have sent. */
	reread(): void {
		if (this.filled && this.connected) this.request(encodeRootRead(), {})
	}

	close(): void {
		this.closed = true
		this.connected = false
		clearTimeout(this.retryTimer)
		this.drop()
		this.emit('close')
	}

	private copiedLeaves(node: number, values: readonly [number, MetaArgument][]): CopiedLeaf[] {
		const link = values.find(([id]) => this.nodeMap?.definitionOf(id)?.name === 'plink')?.[1]
		return values.flatMap(([id, value]) => {
			const definition = this.nodeMap?.definitionOf(id)
			if (!definition || definition.parent !== node || this.readOnly(definition, link) || !isSetValue(value)) return []
			// `$` leaves such as `$solo` are the console's own state, and it ignores sets on them.
			if (definition.name.startsWith('$')) return []
			return [
				{
					name: definition.name,
					index: definition.index,
					value: { type: value.type, value: value.value } as NativeValue,
				},
			]
		})
	}

	/** @returns the leaves the node has no child for */
	private setLeaves(node: number, leaves: readonly LeafSet[]): LeafSet[] {
		const map = this.nodeMap
		if (!map || !this.socket || this.socket.connecting) return []
		const children = map.childrenOf(node).flatMap((id) => map.definitionOf(id) ?? [])
		const missing: LeafSet[] = []
		const sets: [number, NativeValue][] = []
		const linkLeaf = leaves.find((leaf) => leaf.name === 'plink')
		const link = linkLeaf && {
			value: 'text' in linkLeaf ? Number(linkLeaf.text) : (linkLeaf.value as { value?: unknown }).value,
		}
		for (const leaf of leaves) {
			const target = children.find((child) => (leaf.index > 0 ? child.index === leaf.index : child.name === leaf.name))
			if (!target || target.type === 'node' || this.readOnly(target, link)) {
				missing.push(leaf)
				continue
			}
			const value = 'text' in leaf ? toNativeValue(target, { type: 's', value: leaf.text }) : leaf.value
			if (value === undefined || value.type === 'click') {
				this.warnOnce(
					`${this.nodeMap?.pathOf(node)}/${leaf.name}`,
					`Not pasting ${leaf.name}: ${JSON.stringify('text' in leaf ? leaf.text : leaf.value)} is no ${target.type} value`,
				)
				continue
			}
			sets.push([target.id, value])
		}
		if (sets.length === 0) return missing
		this.socket.write(Buffer.concat(sets.map(([id, value]) => encodeNodeSet(id, value))))
		for (const [id, value] of sets) this.applyOwnSet(id, value as MetaArgument)
		this.request(encodeNodeRead(node), {})
		return missing
	}

	/**
	 * A send's pan takes no set while its pan link is on, so the link in the Console Mirror decides, not the read-only flag
	 * the walk or the cached Node Map saw at another link. `link` is a pan link set along with the pan.
	 */
	private readOnly(definition: NodeDefinition, link?: { value?: unknown }): boolean {
		if (definition.name !== 'pan' || definition.type === 'node') return definition.readOnly
		const node = this.nodeMap?.pathOf(definition.parent)
		if (node === undefined || !SEND_NODE.test(node)) return definition.readOnly
		const value = (link ?? this.consoleMirror?.get(`${node}/plink`))?.value
		return typeof value === 'number' && !isNaN(value) ? value !== 0 : definition.readOnly
	}

	private applyOwnSet(id: number, value: MetaArgument): void {
		const set = (): void => this.update(id, value)
		const last = this.pending.at(-1)
		if (last) (last.sets ??= []).push(set)
		else set()
	}

	private request(frame: Buffer, pending: Pending): void {
		this.pending.push(pending)
		this.socket?.write(frame)
	}

	/** Answers in the shape of the OSC `?` reply, one `name  list [item,…]` line per enum child, so the OSC scene list parsing serves both. */
	private list(path: string, id: number): void {
		this.request(encodeDefinitionRequest(id), {
			definitions: [],
			done: (children) => {
				const lines = children
					.filter((child) => child.type === 'enum')
					.map((child) => `${child.name}  list [${(child.items ?? []).map(({ item }) => item).join(',')}]`)
				this.emit('message', { address: path, args: [{ type: 's', value: lines.join('\n') }] } satisfies OscMessage)
			},
		})
	}

	private async define(id: number): Promise<NodeDefinition[]> {
		return new Promise((resolve) => this.request(encodeDefinitionRequest(id), { definitions: [], done: resolve }))
	}

	private connect(): void {
		this.release()
		this.reader = createEngineReader()
		this.nodeMap = undefined
		this.consoleMirror = undefined
		this.filled = false
		this.pending = []
		this.refreshing = new Map()
		this.walking = false
		this.settled = new Set()
		const socket = net.createConnection({ host: this.host, port: this.port })
		this.socket = socket
		socket.setNoDelay(true)
		this.lastError = undefined
		this.deadline(socket, CONNECT_TIMEOUT_MS, `no connection to ${this.host}:${this.port}`)
		socket.on('connect', () => {
			this.deadline(socket, WALK_TIMEOUT_MS, 'the console did not describe its nodes')
			// A new connection gets no change events until it has sent a frame.
			socket.write(Buffer.from(ENGINE_SELECT))
			this.connected = true
			this.emit('connected')
			void this.start(socket)
		})
		socket.on('data', (chunk: Buffer) => this.receive(chunk))
		socket.on('error', (error) => (this.lastError = error.message))
		socket.on('close', () => {
			if (this.closed || this.socket !== socket) return
			this.drop()
			if (this.connected) {
				this.connected = false
				this.emit('disconnected')
			}
			if (!this.lost) this.emit('error', new Error(this.lastError ?? 'the console closed the native connection'))
			this.lost = true
			this.retryTimer = setTimeout(() => this.connect(), this.backoff)
			this.backoff = Math.min(this.backoff * 2, MAX_BACKOFF_MS)
		})
	}

	/**
	 * A change event can arrive while the read is pending, and with a bare end token for an answer its value would be
	 * the only one, so the caller checks the id against the Node Map.
	 */
	private async readText(path: string): Promise<NamedText | undefined> {
		return new Promise((resolve) => {
			const pending: Pending = { values: [] }
			pending.done = () => {
				const [id, value] = pending.values?.at(-1) ?? []
				resolve(id !== undefined && value?.type === 's' && value.value !== '' ? { id, text: value.value } : undefined)
			}
			this.request(encodeNameRead(path), pending)
		})
	}

	private async start(socket: net.Socket): Promise<void> {
		const [firmware, serial] = await Promise.all([this.readText(FIRMWARE_PATH), this.readText(SERIAL_PATH)])
		if (this.socket !== socket) return
		const key = firmware && serial ? { text: `${firmware.text} ${serial.text}`, firmware, serial } : undefined
		const cached = key === undefined ? undefined : cachedMaps.get(key.text)
		if (!cached || !key || !identifies(cached, key)) return this.buildMap(socket, key)
		this.nodeMap = cached
		logger.info(`Node Map: ${cached.size} definitions from the cache for firmware ${key.firmware.text}`)
		this.fillMirror(socket, cached, key)
	}

	private async buildMap(socket: net.Socket, key: CacheKey | undefined): Promise<void> {
		const started = Date.now()
		const map = await walkNodeMap(async (id) => this.define(id))
		if (this.socket !== socket) return
		this.nodeMap = map
		if (key && identifies(map, key)) cachedMaps.set(key.text, map)
		logger.info(`Node Map: ${map.size} definitions, ${map.leaves} leaves, built in ${Date.now() - started} ms`)
		if (map.idOf(PROBE_PATH) === undefined) logger.warn(`The console has no ${PROBE_PATH}; Liveness cannot probe`)
		this.fillMirror(socket, map)
	}

	/** With `cacheKey`, a root read that does not match the map drops it from the cache and walks again. */
	private fillMirror(socket: net.Socket, map: NodeMap, cacheKey?: CacheKey): void {
		const started = Date.now()
		const mirror = new ConsoleMirror(map)
		this.consoleMirror = mirror
		this.strays = 0
		this.deadline(socket, FILL_TIMEOUT_MS, 'the console did not send its values')
		this.request(encodeRootRead(), {
			done: () => {
				if (this.socket !== socket) return
				clearTimeout(this.connectTimer)
				if (cacheKey && (this.strays > 0 || mirror.size !== map.leaves)) {
					logger.info(`The cached Node Map does not match the console's values; walking the tree again`)
					cachedMaps.delete(cacheKey.text)
					this.consoleMirror = undefined
					this.nodeMap = undefined
					this.deadline(socket, WALK_TIMEOUT_MS, 'the console did not describe its nodes')
					void this.buildMap(socket, cacheKey)
					return
				}
				this.filled = true
				logger.info(`Console Mirror: ${mirror.size} values, read in ${Date.now() - started} ms`)
				this.backoff = FIRST_BACKOFF_MS
				this.lost = false
				this.emit('ready')
			},
		})
	}

	private deadline(socket: net.Socket, ms: number, failure: string): void {
		clearTimeout(this.connectTimer)
		this.connectTimer = setTimeout(() => {
			this.lastError = `${failure} within ${ms / 1000} s`
			socket.destroy()
		}, ms)
	}

	private receive(chunk: Buffer): void {
		if (this.filled) this.emit('heard')
		for (const message of this.reader.push(chunk)) this.handle(message)
	}

	private handle(message: EngineMessage): void {
		switch (message.kind) {
			case 'definition':
				this.pending[0]?.definitions?.push(message.definition)
				return
			case 'end': {
				const pending = this.pending.shift()
				pending?.done?.(pending.definitions ?? [])
				pending?.sets?.forEach((set) => set())
				pending?.waiters?.forEach((waiter) => waiter())
				return
			}
			case 'value':
				this.pending[0]?.values?.push([message.id, message.value])
				this.update(message.id, message.value)
		}
	}

	private update(id: number, value: MetaArgument): void {
		if (!this.consoleMirror) return
		const previous = this.consoleMirror.valueOf(id)
		const path = this.consoleMirror.apply(id, value)
		if (!this.filled) {
			// A model swapped for one with as many slots keeps every id, so only the value types show a stale map.
			const definition = this.nodeMap?.definitionOf(id)
			if (!definition || ARG_TYPE[definition.type] !== value.type) this.strays++
			return
		}
		this.checkTree(id, path, value, previous)
		const definition = path === undefined ? undefined : this.nodeMap?.definition(path)
		if (!definition || !path) return
		const args = [toOscArg(definition, value)]
		this.emit('message', { address: path, args } satisfies OscMessage)
		if (path === PROBE_PATH) this.emit('message', { address: PROBE_ADDRESS, args } satisfies OscMessage)
	}

	private warnOnce(path: string, message: string): void {
		if (this.warned.has(path)) return
		this.warned.add(path)
		logger.warn(message)
	}

	private checkTree(
		id: number,
		path: string | undefined,
		value: MetaArgument,
		previous: MetaArgument | undefined,
	): void {
		const map = this.nodeMap
		if (!map) return
		// A slot burst follows a model change before the new definitions are in.
		const settling = this.walking || this.refreshing.size > 0
		if (path === undefined) {
			if (settling || this.settled.has(id)) return
			this.settled.add(id)
			void this.walk(`unknown id ${hex(id)}`)
			return
		}
		const definition = map.definitionOf(id)
		if (definition && ARG_TYPE[definition.type] !== value.type) {
			if (settling || this.settled.has(id)) return
			this.settled.add(id)
			this.refresh(definition.parent, `${path} came as '${value.type}', defined as ${definition.type}`)
			return
		}
		if (previous?.value === value.value) return
		const target = nodeFollowing(path)
		const targetId = target === undefined ? undefined : map.idOf(target)
		if (targetId !== undefined) this.refresh(targetId, `${path} changed`)
	}

	private refresh(node: number, reason: string): void {
		logger.info(`Re-reading ${this.nodeMap?.pathOf(node) ?? '/'}: ${reason}`)
		this.refreshing.set(node, (this.refreshing.get(node) ?? 0) + 1)
		this.request(encodeDefinitionRequest(node), {
			definitions: [],
			done: (definitions) => this.replaceChildren(node, definitions),
		})
		this.request(node === ROOT_ID ? encodeRootRead() : encodeNodeRead(node), {
			done: () => {
				const left = (this.refreshing.get(node) ?? 1) - 1
				if (left > 0) this.refreshing.set(node, left)
				else this.refreshing.delete(node)
			},
		})
	}

	private replaceChildren(node: number, definitions: readonly NodeDefinition[]): void {
		const map = this.nodeMap
		if (!map) return
		const before = leafPaths(map, node)
		this.consoleMirror?.forget(map.replaceChildren(node, definitions))
		this.reportRemoved(before)
	}

	private reportRemoved(paths: readonly string[]): void {
		const removed = paths.filter((path) => this.nodeMap?.definition(path) === undefined)
		if (this.filled && removed.length > 0) this.emit('removed', removed)
	}

	private async walk(reason: string): Promise<void> {
		const socket = this.socket
		logger.info(`Re-reading the whole tree: ${reason}`)
		this.walking = true
		const map = await walkNodeMap(async (id) => this.define(id))
		if (this.socket !== socket) return
		for (const [key, cached] of cachedMaps) if (cached === this.nodeMap) cachedMaps.set(key, map)
		const before = this.nodeMap ? leafPaths(this.nodeMap, ROOT_ID) : []
		this.nodeMap = map
		this.consoleMirror?.remap(map)
		this.reportRemoved(before)
		this.request(encodeRootRead(), { done: () => (this.walking = false) })
	}

	private release(): void {
		for (const pending of this.pending) pending.waiters?.forEach((waiter) => waiter())
		this.pending = []
	}

	private drop(): void {
		clearTimeout(this.connectTimer)
		this.release()
		const socket = this.socket
		this.socket = undefined
		if (!socket) return
		socket.removeAllListeners()
		socket.on('error', () => undefined)
		socket.destroy()
	}
}
