import EventEmitter from 'events'
import type { ModelSpec } from '../models/types.js'
import { WingState } from '../state/index.js'
import type { MirrorRead } from '../state/state.js'
import PQueue from 'p-queue'
import type { OscMessage } from 'osc'
import type osc from 'osc'
import debounceFn, { type DebouncedFunction } from 'debounce-fn'
import { createModuleLogger } from '@companion-module/base'
import { match, resolve, type StripParam } from '../paths/index.js'
import type { ConsoleWire } from './console-session.js'
import { Library } from '../commands/control.js'

const logger = createModuleLogger('State')

const PLAIN_TWIN: Partial<Record<StripParam, StripParam>> = { effectiveFader: 'fader', effectiveMute: 'mute' }

/**
 * Shortest time between two Gets of the same plain value prompted by its `$` twin, in ms.
 * Half the default variable update rate, so variables still see a fresh value on each update,
 * while a DCA move, which sends `$fdr` for every member strip, costs at most two Gets per strip and second.
 */
export const STATE_REGET_INTERVAL = 500

/** Quiet time after the last `$scenes` event before the library is listed again, in ms. */
export const SCENE_RELIST_WAIT = 100

const RE_CTL_LIB = /\/\$ctl\/lib/
const RE_SCENES = /\$scenes\s+list\s+\[([^\]]+)\]/

/** @returns undefined for a message that is no `?` reply of the library */
export function sceneListOf(msg: OscMessage): string[] | undefined {
	if (!RE_CTL_LIB.test(msg.address)) return undefined
	const scenes = String((msg.args as osc.MetaArgument[] | undefined)?.[0]?.value ?? '').match(RE_SCENES)
	return scenes?.[1].split(',').map((s) => s.trim())
}

interface InFlightRequest {
	settle: (answered: boolean) => void
	answered: Promise<boolean>
}

/**
 * Manages the internal state of the Behringer Wing, processes OSC messages, and emits state updates.
 * Handles request queueing and state synchronization.
 */
export class StateHandler extends EventEmitter {
	private model: ModelSpec
	private readonly wire: ConsoleWire
	state?: WingState

	private inFlightRequests = new Map<string, InFlightRequest>()
	private readonly waiters = new Set<(answered: boolean) => void>()
	private readonly regets = new Map<string, { timer: NodeJS.Timeout; pending: boolean }>()
	private readonly nodeDataWaiters = new Map<string, Set<(data: string | undefined) => void>>()
	private readonly requestQueue: PQueue = new PQueue({
		concurrency: 100,
		timeout: 200,
		throwOnTimeout: true,
	})

	private readonly debounceUpdateCompanion: DebouncedFunction<[], void>
	private readonly debounceSceneRelist = debounceFn(() => this.list(Library.node), { wait: SCENE_RELIST_WAIT })

	/**
	 * Create a new StateHandler.
	 * @param model Model specification for the device.
	 */
	constructor(
		model: ModelSpec,
		wire: ConsoleWire,
		private readonly mirror?: MirrorRead,
	) {
		super()
		this.model = model
		this.wire = wire
		this.state = new WingState(model, mirror)

		this.debounceUpdateCompanion = debounceFn(this.updateCompanionWithState.bind(this), {
			wait: 200,
			maxWait: 2000,
			before: false,
			after: true,
		})
	}

	private updateCompanionWithState(): void {
		logger.debug('Triggering Companion update from changed state')
		this.state?.updateNames(this.model)
		this.emit('update')
	}

	/**
	 * Set the request queue timeout.
	 * @param timeout Timeout in milliseconds.
	 */
	setTimeout(timeout: number): void {
		this.requestQueue.timeout = timeout
	}

	/**
	 * Update internal lists (e.g., scenes) based on OSC message content.
	 * @param msg OSC message to process.
	 * @returns true if a structural change occurred that requires updating Companion, false otherwise
	 */
	private updateLists(msg: osc.OscMessage): boolean {
		const sceneList = sceneListOf(msg)
		if (!sceneList) return false
		const newScenes = sceneList.map((s) => ({ id: s, label: s }))
		const newSceneNameToIdMap = new Map(sceneList.map((s, i) => [s, i + 1]))

		const mapsEqual = (a: Map<string, number>, b: Map<string, number>): boolean => {
			if (a.size !== b.size) return false
			for (const [k, v] of a.entries()) {
				if (b.get(k) !== v) return false
			}
			return true
		}

		if (!mapsEqual(this.state!.sceneNameToIdMap, newSceneNameToIdMap)) {
			logger.info('Updating scene map')
			this.state!.namedChoices.scenes = newScenes
			this.state!.sceneNameToIdMap = newSceneNameToIdMap
			return true
		}
		return false
	}

	/**
	 * Process an OSC message, update state, and emit events as needed.
	 * @param msg OSC message to process.
	 */
	processMessage(msgs: ReadonlySet<OscMessage>): void {
		for (const msg of msgs) {
			const { address, args } = msg

			const inFlight = this.inFlightRequests.get(address)
			const value = args as osc.MetaArgument[]
			const nodeData = value.length === 1 && value[0].type === 's' ? value[0].value : undefined
			// A plain Get on a node also answers on its address, with the child names, which are no node data
			if (nodeData?.includes('=')) this.nodeDataWaiters.get(address)?.forEach((settle) => settle(nodeData))
			this.state?.set(address, value)
			if (inFlight) {
				logger.debug(`Received answer for request ${address}`)
				this.inFlightRequests.delete(address)
				inFlight.settle(true)
			}

			const stringValue = value[0].value
			logger.debug(`State updated for ${address}: ${stringValue}`)

			// A library change sends only the first scene name on $scenes, so the list comes from a fresh `?` reply
			if (address === Library.scenes && !inFlight) this.debounceSceneRelist()

			const hadStructuralChange = this.updateLists(msg)
			if (!inFlight && hadStructuralChange) {
				this.requestUpdate()
			}
		}
		this.regetPlainTwins(msgs)
	}

	/**
	 * The console reports a Set made over OSC only through the `$` twin, so the plain value has to be fetched.
	 * A plain value right before the twin or anywhere after it in the batch counts as current: a change at the
	 * console sends the pair together, while a plain value further back may be an older reply.
	 * Gets at most once per path and STATE_REGET_INTERVAL, with one trailing Get for events that arrived meanwhile.
	 * @param msgs One processed batch of messages, in arrival order.
	 */
	private regetPlainTwins(msgs: ReadonlySet<OscMessage>): void {
		if (this.wire.reportsPlainChanges) return
		const addresses = [...msgs].map((msg) => msg.address)
		const lastIndex = new Map(addresses.map((address, i) => [address, i]))
		addresses.forEach((address, i) => {
			const reget = this.regets.get(address)
			if (reget) reget.pending = false

			const hit = match(address)
			if (hit?.type !== 'strip') return
			const twin = PLAIN_TWIN[hit.param]
			const plain = twin && resolve(hit.strip, twin)
			if (plain === undefined) return
			if (addresses[i - 1] === plain || (lastIndex.get(plain) ?? -1) > i) return

			const running = this.regets.get(plain)
			if (running) {
				running.pending = true
			} else {
				this.startReget(plain)
			}
		})
	}

	private startReget(path: string): void {
		void this.request(path)
		const reget = {
			pending: false,
			timer: setTimeout(() => {
				this.regets.delete(path)
				if (reget.pending) this.startReget(path)
			}, STATE_REGET_INTERVAL),
		}
		this.regets.set(path, reget)
	}

	/**
	 * Get the value at `path` from the console and wait for the reply, joining a request already in flight.
	 * @returns true once the reply is in the state; false when no reply arrived within the request timeout,
	 * or when the state was cleared meanwhile.
	 */
	async read(path: string): Promise<boolean> {
		return new Promise<boolean>((resolve) => {
			const settle = (answered: boolean): void => {
				this.waiters.delete(settle)
				resolve(answered)
			}
			this.waiters.add(settle)
			void this.request(path).then(settle)
		})
	}

	list(path: string): void {
		void this.request(path, '?')
	}

	/**
	 * @returns the data, or undefined when no answer arrived within the request timeout or the state was cleared
	 */
	async readNode(path: string): Promise<string | undefined> {
		return new Promise((resolve) => {
			const waiters = this.nodeDataWaiters.get(path) ?? new Set()
			const settle = (data: string | undefined): void => {
				clearTimeout(timer)
				waiters.delete(settle)
				if (waiters.size === 0) this.nodeDataWaiters.delete(path)
				resolve(data)
			}
			const timer = setTimeout(() => settle(undefined), this.requestQueue.timeout ?? 200)
			waiters.add(settle)
			this.nodeDataWaiters.set(path, waiters)
			this.wire.get(path, { node: '*' })
		})
	}

	private async request(path: string, node?: '?'): Promise<boolean> {
		try {
			const request = await this.requestQueue.add(async () => {
				const inFlight = this.inFlightRequests.get(path)
				if (inFlight) {
					logger.debug(`Request already in flight for ${path}, skipping`)
					// Waiting outside the queue keeps a duplicate from holding a slot or timing out on its own
					return inFlight
				}

				logger.debug(`Requesting ${path}`)
				let settle: (answered: boolean) => void = () => {}
				const answered = new Promise<boolean>((resolve) => (settle = resolve))
				const ownRequest = { settle, answered }
				this.inFlightRequests.set(path, ownRequest)

				this.wire.get(path, { node })
				await answered
				return ownRequest
			})
			return (await request?.answered) ?? false
		} catch (e: unknown) {
			this.inFlightRequests.get(path)?.settle(false)
			this.inFlightRequests.delete(path)
			this.emit('request-failed', path)
			logger.warn(`Request failed for ${path} after timeout (${e})`)
			return false
		}
	}

	/**
	 * Reset the internal state to initial values and stop the re-gets and requests still pending.
	 * Requests in flight settle as answered, so none of them is reported as failed.
	 */
	clearState(): void {
		this.requestQueue.clear()
		// Cleared queue tasks never run, so their waiters would wait forever
		this.waiters.forEach((settle) => settle(false))
		this.nodeDataWaiters.forEach((waiters) => waiters.forEach((settle) => settle(undefined)))
		this.inFlightRequests.forEach((request) => request.settle(true))
		this.inFlightRequests.clear()
		this.regets.forEach((reget) => clearTimeout(reget.timer))
		this.regets.clear()
		this.debounceSceneRelist.cancel()
		this.state = new WingState(this.model, this.mirror)
		logger.debug('State cleared')
	}

	forget(paths: readonly string[]): void {
		for (const path of paths) this.state?.forget(path)
	}

	/**
	 * Request a debounced update to Companion with the current state.
	 */
	requestUpdate(): void {
		this.debounceUpdateCompanion()
	}

	destroy(): void {
		this.debounceUpdateCompanion.cancel()
		this.clearState()
	}
}
