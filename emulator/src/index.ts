import { networkInterfaces } from 'node:os'
import {
	controlStep,
	isPresent,
	missingHardware,
	parseControl,
	type ControlAction,
	type ControlOutcome,
} from './custom-control.ts'

export type { ControlOutcome } from './custom-control.ts'
import { eventArgs, formatAscii, getReplyArgs, rawValue, reported } from './format.ts'
import { createMeterStore, type MeterStrip } from './meters.ts'
import { openNativeServer, type MeterFault, type MeterReport, type NativeSetter } from './native-server.ts'
import { createMessageLog, type LogEntry, type LogMatch, type Problem, type WaitOptions } from './log.ts'
import { delayAmountPath, delayInMode, definitionInMode } from './delay.ts'
import { respondToNode } from './nodes.ts'
import { applyConsoleValue, applySet, isToggle } from './set-rules.ts'
import { createNativeTree, definitionDefault, SCENES_PATH, sceneNames, valueDefinition } from './native-tree.ts'
import { loadTree } from './schema-tree.ts'
import { isLinkedSendPan } from './send-pan.ts'
import { resolveState, type StartupState } from './state.ts'
import { createSubscription, SUBSCRIBE_ADDRESSES } from './subscription.ts'
import { decodeMessage, openTransport, peerLabel, samePeer, type Message, type Peer } from './transport.ts'
import type { Definition, Tree, Value } from './tree.ts'
import type { NativeDefinition } from '../../schema/native-definitions.ts'
import type osc from 'osc'
import { createValueStore } from './values.ts'

export { readStateFile, type StartupState } from './state.ts'
export type { LogEntry, Problem } from './log.ts'
export { METER_STRIPS, type MeterStrip } from './meters.ts'
export type { MeterFault, MeterReport } from './native-server.ts'

export type Model = 'full' | 'rack' | 'compact'

export interface StartOptions {
	model?: Model
	/** Laid over the baseline values; together they are the startup state that `reset` returns to. */
	state?: StartupState
	host?: string
	/** 0 picks a free port. */
	port?: number
	/** The native protocol's TCP port, which serves meters; 0 picks a free port. */
	nativePort?: number
}

export interface ValueReading {
	ascii: string
	/** The value scaled to 0..1, as in the second field of a numeric Get reply. */
	raw: number
	/** In Set terms, so it differs from `ascii` on the params a Get reads off by one. */
	value: Value
}

export interface EditOutcome {
	/** The stored value as the console's ascii text, which shows any snapping to the step. */
	ascii: string
	problem?: 'clamped'
}

export interface EmulatorStatus {
	model: Model
	/** The bind address. */
	host: string
	port: number
	nativePort: number
	/** The live meter reports, one per connection and report id. */
	meters: MeterReport[]
	/** Open native connections, each of which gets the console-side changes; absent when there are none. */
	nativeClients?: number
	holder?: {
		/** `ip:port` of the Subscription holder. */
		peer: string
		/** Milliseconds since the epoch of its last renewal. */
		renewedAt: number
	}
}

export interface Emulator {
	port: number
	/** The native protocol's TCP port. */
	nativePort: number
	/** Throws on a path that is not in the tree. */
	get(path: string): ValueReading
	/**
	 * A change at the console surface, typed as the console's ascii text.
	 * Throws with the reason on a path that is not in the tree or a value the parameter does not accept.
	 */
	edit(path: string, ascii: string): EditOutcome
	/**
	 * Console-side actions on a Custom Control, the node such as `/$ctl/user/U1/1/bu`. A control in a MIDI mode stores
	 * the new `…/val` and pushes it like an edit; any other mode does nothing. Throw on a path that is not a button
	 * (press, release, tap) or an encoder (turn), and on a bank the model has no hardware for.
	 */
	press(control: string): ControlOutcome
	release(control: string): ControlOutcome
	/** A press, then a release; returns the press's outcome. */
	tap(control: string): ControlOutcome
	/** `delta` is a whole number of steps, negative to the left. */
	turn(control: string, delta: number): ControlOutcome
	/** The names directly under a node, in tree order, with `/` as the root; undefined for a leaf or an unknown path. */
	children(path: string): string[] | undefined
	/** Returns every value to the startup state, with every meter silent and meter noise off. */
	reset(): void
	/** The current values that differ from the baseline, in the state-file format, so they load back through `state`. */
	state(): StartupState
	status(): EmulatorStatus
	/** Oldest first; a snapshot taken when read. */
	readonly log: LogEntry[]
	/** Calls `listener` with every message logged from now on; returns the call that stops it. */
	onLog(listener: (entry: LogEntry) => void): () => void
	clearLog(): void
	/** Resolves with the first matching message in the log, or with the next one to arrive; rejects on timeout. */
	waitFor(match: LogMatch, options?: WaitOptions): Promise<LogEntry>
	/**
	 * Sets the meters of one strip, as every report that includes it sends them from the next packet on. A number is
	 * a level in dB for the strip's inputs and outputs (DCA pre and post, monitor buses, RTA bands); an object sets
	 * named words, such as `{ outputLeft: -6, gateLed: 1 }`. `-Infinity` is silence, where all levels start.
	 * Throws on an unknown strip, index or word.
	 */
	setMeter(strip: MeterStrip, index: number, values: number | Record<string, number>): void
	/** While on, every level that is not silent drops by up to 3 dB at random in each packet. */
	meterNoise(on: boolean): void
	/** Test-only: see `MeterFault`. Resolves once the native port listens again after `refuse`. */
	meterFault(fault: MeterFault): Promise<void>
	/** Test-only: while on, nothing goes out, meter packets included; incoming messages are still logged. */
	silence(on: boolean): void
	/** Test-only: a Rival takes the Subscription, so its holder gets no events until it renews. */
	stealSubscription(): void
	/**
	 * Test-only: silent for `ms`, then answers again with the values kept and no Subscription holder. Native connections
	 * are closed, and new ones are closed at once until the restart ends.
	 */
	restart(ms: number): void
	/** Closes the sockets and clears all timers. */
	stop(): Promise<void>
}

/** `wing-compact` is what a WING Compact reports and `ngc-full` what the protocol document gives for the full console. */
const MODEL_NAMES: Record<Model, string> = {
	full: 'ngc-full',
	// Unconfirmed: no console or document shows the Rack's string.
	rack: 'wing-rack',
	compact: 'wing-compact',
}

export const MODELS = Object.keys(MODEL_NAMES) as Model[]

const CONSOLE_NAME = 'WING-EMU'
const SERIAL = 'EMU-0000001'
const FIRMWARE = '3.0.5'

/** The discard port, so events to the Rival land nowhere. */
const RIVAL_PORT = 9

/** Starts an Emulator that answers like a WING console until `stop` is called. */
export async function startEmulator(options: StartOptions = {}): Promise<Emulator> {
	const model = options.model ?? 'compact'
	const host = options.host ?? '127.0.0.1'

	const identity = ['WING', reportedAddress(host), CONSOLE_NAME, MODEL_NAMES[model], SERIAL, FIRMWARE].join(',')
	const tree = loadTree()
	const values = createValueStore(tree, resolveState(tree, options.state ?? {}))

	const present = (path: string): boolean => isPresent(path, (modePath) => values.get(modePath))

	/** Leaves only, and only those the current modes of their controls show. */
	const find = (path: string): { definition: Definition; value: Value } | undefined => {
		const definition = tree.lookup(path)
		const value = values.get(path)
		if (!definition || value === undefined || !present(path)) return undefined
		return { definition: definitionInMode(path, definition, (modePath) => values.get(modePath)), value }
	}
	const leaf = (path: string): { definition: Definition; value: Value } => {
		const found = find(path)
		if (!found) throw new Error(`Unknown path ${path}`)
		return found
	}

	let nativeOnly = new Map<string, Value>()
	const nativeTree = createNativeTree((path, captured) => {
		if (tree.lookup(path)) return values.get(path)
		const definition = valueDefinition(captured)
		return nativeOnly.get(path) ?? (definition && definitionDefault(definition))
	})

	/** A leaf the native tree shows: from the OSC tree when it has the path, else held apart with the capture's default. */
	const nativeLeaf = (path: string): { definition: Definition; value: Value; shared: boolean } | undefined => {
		const captured = nativeTree.lookup(path)
		if (!captured) return undefined
		// The OSC tree hides some slots the captured tree shows, such as a user encoder's `ch`; those stay native-only.
		const found = tree.lookup(path) && find(path)
		if (found) return { ...found, shared: true }
		const definition = valueDefinition(captured)
		if (!definition) return undefined
		return { definition, value: nativeOnly.get(path) ?? definitionDefault(definition), shared: false }
	}

	const nativeArg = (captured: NativeDefinition, definition: Definition, value: Value): osc.MetaArgument =>
		captured.type === 'fenum' ? { type: 'f', value: Number(value) } : nativeEventArg(captured.path, definition, value)

	const pushModelBurst = (path: string, setter: NativeSetter | undefined): void => {
		for (const slot of nativeTree.modelBurst(path)) {
			const found = nativeLeaf(slot.path)
			if (found) native.push(slot.path, nativeArg(slot, found.definition, found.value), setter)
		}
	}

	const childrenOf = (path: string): string[] | undefined =>
		tree.children(path)?.filter((name) => present(`${path}/${name}`))

	const log = createMessageLog()
	const subscription = createSubscription()
	let silenced = false
	let restarting: ReturnType<typeof setTimeout> | undefined
	const rival: Peer = { address: host, port: RIVAL_PORT }

	const logLabel = (peer: Peer): string =>
		subscription.is(peer) && !samePeer(peer, rival) ? 'module' : peerLabel(peer)

	/**
	 * Tells the holder about a change: one at the console or by a native set on the path and its `$`-twin, an OSC
	 * client's Set on the twin only. Unlike a real console, it never drops a twin event, and a twin carries the parent's
	 * value instead of the effective one after DCAs, mute groups and linked sources. Every change also goes to every
	 * native client but the one that set it, on the path and its twin.
	 */
	const notify = (path: string, origin: 'console' | 'osc' | { native: NativeSetter }): void => {
		const { definition, value } = leaf(path)
		const setter = typeof origin === 'object' ? origin.native : undefined
		const twin = twinPath(path)
		const twinDefinition = twin && tree.lookup(twin)
		native.push(path, nativeEventArg(path, definition, value), setter)
		if (twinDefinition) native.push(twin, nativeEventArg(twin, twinDefinition, value), setter)
		pushModelBurst(path, setter)
		const holder = subscription.holder
		if (!holder) return
		if (origin !== 'osc') send(holder, { address: path, args: eventArgs(definition, value) })
		if (twinDefinition) send(holder, { address: twin, args: eventArgs(twinDefinition, value) })
	}

	/** Stores a value; a delay mode change also moves the stored delay, as a console-side change. Returns what it moved. */
	const store = (path: string, value: Value): string[] => {
		const amount = delayAmountPath(path)
		const before = amount === undefined ? undefined : find(amount)
		values.set(path, value)
		if (!amount || !before) return []
		const after = leaf(amount).definition
		if (before.definition.type !== 'float' || after.type !== 'float') return []
		const moved = delayInMode(Number(before.value), before.definition, after)
		if (moved === before.value) return []
		values.set(amount, moved)
		return [amount]
	}

	/** The single way out: every outgoing message is logged. */
	const send = (peer: Peer, message: Message): void => {
		// A message without arguments crashes the module's message handler.
		if (message.args.length === 0) throw new Error(`Refusing to send ${message.address} without arguments`)
		if (silenced || restarting) return
		log.add({ direction: 'out', peer: logLabel(peer), address: message.address, args: message.args })
		transport.send(peer, message)
	}

	const respond = (message: Message, peer: Peer): Response => {
		if (message.address === '/?') {
			return { reply: { address: '/*', args: [{ type: 's', value: identity }] } }
		}
		if (SUBSCRIBE_ADDRESSES.has(message.address)) {
			subscription.take(peer)
			return {}
		}
		if (childrenOf(message.address)) return respondToNode(tree, values, message, childrenOf)
		const found = find(message.address)
		if (!found) return { problem: 'unknown' }
		const { definition, value } = found
		if (message.args.length === 0) {
			return { reply: { address: message.address, args: getReplyArgs(definition, value) } }
		}
		if (definition.readOnly || isLinkedSendPan(message.address, (path) => values.get(path))) {
			return { reply: { address: message.address, args: eventArgs(definition, value) }, problem: 'read-only' }
		}
		const outcome = applySet(definition, message.args[0], value)
		if (outcome.value === undefined) return { problem: outcome.problem }
		const moved = store(message.address, outcome.value)
		return { problem: outcome.problem, changed: [message.address], moved }
	}

	const receive = (message: Message, peer: Peer): void => {
		// A restarting console acts on nothing, so a renewal during the restart does not count.
		const { reply, problem, changed, moved }: Response = restarting ? {} : respond(message, peer)
		log.add({
			direction: 'in',
			peer: logLabel(peer),
			address: message.address,
			args: message.args,
			...(problem && { problem }),
		})
		if (reply) send(peer, reply)
		changed?.forEach((path) => notify(path, 'osc'))
		moved?.forEach((path) => notify(path, 'console'))
	}

	const transport = await openTransport(host, options.port ?? 0, (data, peer) => {
		const message = decodeMessage(data)
		if (message) receive(message, peer)
	})

	const meters = createMeterStore()
	let native: Awaited<ReturnType<typeof openNativeServer>>
	try {
		native = await openNativeServer({
			host,
			port: options.nativePort ?? 0,
			tree: nativeTree,
			values: {
				read: (path) => {
					const found = nativeLeaf(path)
					return found && nativeArg(nativeTree.lookup(path)!, found.definition, found.value)
				},
				set: (path, arg, setter) => {
					const found = nativeLeaf(path)
					if (!found) return 'unknown'
					const { definition, value, shared } = found
					if (definition.readOnly || isLinkedSendPan(path, (leafPath) => values.get(leafPath))) return 'read-only'
					// Over the native protocol a WING Compact ignored `-1`; the click token toggles instead.
					if (isToggle(definition, arg)) return 'ignored'
					const outcome =
						definition.type === 'int' && arg.type !== 's'
							? applyConsoleValue(definition, arg)
							: applySet(definition, fenumItem(nativeTree.lookup(path)!, definition, arg), value)
					if (outcome.value === undefined) return outcome.problem
					if (shared) {
						const moved = store(path, outcome.value)
						notify(path, { native: setter })
						moved.forEach((amount) => notify(amount, 'console'))
					} else {
						nativeOnly.set(path, outcome.value)
						native.push(path, nativeArg(nativeTree.lookup(path)!, definition, outcome.value), setter)
						pushModelBurst(path, setter)
					}
					return outcome.problem
				},
			},
			meters,
			log,
			silenced: () => silenced || restarting !== undefined,
		})
	} catch (error) {
		await transport.close()
		throw error
	}

	const act = (control: string, action: ControlAction): ControlOutcome => {
		const parsed = parseControl(control)
		if (!parsed || !tree.children(control)) throw new Error(`Not a Custom Control: ${control}`)
		if (action.name === 'turn' && parsed.kind !== 'enc') throw new Error(`${control} is a button; press or release it`)
		if (action.name !== 'turn' && parsed.kind === 'enc') throw new Error(`${control} is an encoder; turn it`)
		const missing = missingHardware(model === 'compact', MODEL_NAMES[model], parsed.bank)
		if (missing) throw new Error(missing)

		const mode = leaf(`${control}/mode`).value
		const valPath = `${control}/val`
		const stored = Number(values.get(valPath) ?? 0)
		const step = controlStep(parsed.kind, mode, action, stored)
		if (step.value === undefined) return step
		values.set(valPath, step.value)
		notify(valPath, 'console')
		return step
	}

	let stopped: Promise<void> | undefined

	return {
		port: transport.port,
		nativePort: native.port,
		get log() {
			return log.entries()
		},
		onLog: (listener) => log.subscribe(listener),
		clearLog: () => {
			log.clear()
		},
		waitFor: async (match, waitOptions) => log.waitFor(match, waitOptions),
		get: (path) => {
			const { definition, value } = leaf(path)
			return { ascii: formatAscii(definition, value), raw: rawValue(definition, value), value }
		},
		edit: (path, ascii) => {
			const { definition } = leaf(path)
			const outcome = applyConsoleValue(definition, { type: 's', value: ascii })
			if (outcome.value === undefined) throw new Error(`${path} does not accept ${JSON.stringify(ascii)}`)
			const moved = store(path, outcome.value)
			notify(path, 'console')
			moved.forEach((amount) => notify(amount, 'console'))
			const stored = formatAscii(definition, outcome.value)
			return outcome.problem === 'clamped' ? { ascii: stored, problem: 'clamped' } : { ascii: stored }
		},
		press: (control) => act(control, { name: 'press' }),
		release: (control) => act(control, { name: 'release' }),
		tap: (control) => {
			const pressed = act(control, { name: 'press' })
			act(control, { name: 'release' })
			return pressed
		},
		turn: (control, delta) => {
			if (!Number.isInteger(delta) || delta === 0) throw new Error('turn takes a whole number of steps other than 0')
			return act(control, { name: 'turn', delta })
		},
		silence: (on) => {
			silenced = on
		},
		setMeter: (strip, index, input) => {
			meters.set(strip, index, input)
		},
		meterNoise: (on) => {
			meters.noise(on)
		},
		meterFault: async (fault) => native.fault(fault),
		stealSubscription: () => {
			subscription.take(rival)
		},
		restart: (ms) => {
			clearTimeout(restarting)
			subscription.drop()
			native.disconnectAll()
			native.booting(true)
			restarting = setTimeout(() => {
				restarting = undefined
				native.booting(false)
			}, ms)
		},
		children: (path) => (path === '/' ? topLevelNames(tree) : childrenOf(path)),
		reset: () => {
			values.reset()
			nativeOnly = new Map()
			meters.reset()
			meters.noise(false)
		},
		state: () =>
			// Values a mode hides are kept: they are stored, and come back when the mode does.
			Object.fromEntries(
				[...values.changed()].flatMap(([path, value]) => {
					const definition = tree.lookup(path)
					return definition ? [[path, reported(definition, value)]] : []
				}),
			),
		status: () => {
			const { holder, renewedAt } = subscription
			const nativeClients = native.clients()
			return {
				model,
				host,
				port: transport.port,
				nativePort: native.port,
				meters: native.reports(),
				...(nativeClients > 0 && { nativeClients }),
				...(holder && renewedAt !== undefined && { holder: { peer: peerLabel(holder), renewedAt } }),
			}
		},
		stop: async () => {
			stopped ??= (async () => {
				clearTimeout(restarting)
				subscription.drop()
				log.dispose()
				await Promise.all([transport.close(), native.close()])
			})()
			return stopped
		},
	}
}

interface Response {
	reply?: Message
	problem?: Problem
	changed?: string[]
	moved?: string[]
}

// An OSC int is offset by its minimum, as a WING Compact on FW 3.1.1 showed; the native int is the value its text shows.
// The native $scenes carries only the first scene name, on a read and on every library change alike.
function nativeEventArg(path: string, definition: Definition, value: Value): osc.MetaArgument {
	if (path === SCENES_PATH) return { type: 's', value: sceneNames(value)[0] ?? '' }
	if (definition.type === 'int') return { type: 'i', value: Number(reported(definition, value)) }
	return eventArgs(definition, value)[0]
}

function fenumItem(captured: NativeDefinition, definition: Definition, arg: osc.MetaArgument): osc.MetaArgument {
	if (captured.type !== 'fenum' || definition.type !== 'enum' || arg.type !== 'f') return arg
	const item = definition.items.find((entry) => Math.fround(Number(entry)) === Math.fround(arg.value))
	return item === undefined ? arg : { type: 's', value: item }
}

/** The `$` sibling whose event follows a change to `path`; none when `path` is itself a twin. */
function twinPath(path: string): string | undefined {
	const slash = path.lastIndexOf('/')
	const name = path.slice(slash + 1)
	return name.startsWith('$') ? undefined : `${path.slice(0, slash)}/$${name}`
}

/** The address the `/?` reply names: the bind address, or this machine's first IPv4 address when bound to all. */
function reportedAddress(host: string): string {
	if (host !== '0.0.0.0') return host
	const addresses = Object.values(networkInterfaces()).flatMap((entries) => entries ?? [])
	const external = addresses.find((entry) => entry.family === 'IPv4' && !entry.internal)
	return external?.address ?? '127.0.0.1'
}

/** The first path segments in tree order; the root is not a node in the tree, as the console does not answer it. */
function topLevelNames(tree: Tree): string[] {
	const names = new Set<string>()
	for (const path of tree.paths()) names.add(path.split('/')[1])
	return [...names]
}
