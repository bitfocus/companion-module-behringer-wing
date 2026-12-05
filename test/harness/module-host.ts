import type {
	CompanionActionDefinition,
	CompanionActionDefinitions,
	CompanionFeedbackDefinition,
	CompanionFeedbackDefinitions,
	CompanionOptionValues,
	CompanionVariableDefinitions,
	CompanionVariableValues,
	InstanceStatus,
	JsonValue,
} from '@companion-module/base'
import type { InstanceContext } from '@companion-module/base/host-api'
import WingInstance from '../../src/index.ts'
import { WingDeviceDetectorInstance } from '../../src/handlers/device-detector.ts'
import { ConnectionHandler } from '../../src/handlers/connection-handler.ts'
import type { WingConfig } from '../../src/config.ts'
import type { WingTypes } from '../../src/types.ts'

export interface HostStatus {
	status: InstanceStatus | undefined
	message: string | null
}

export interface LogLine {
	level: string
	message: string
}

export interface SentCommand {
	address: string
	/** Absent for a Get. */
	argument?: number | string
}

export interface UntilOptions {
	/** Fake time allowed before giving up, in ms. */
	timeout?: number
}

export interface PlacedAction {
	readonly id: string
	readonly actionId: string
	readonly options: CompanionOptionValues
	/** Runs the action's callback, as a button press would. */
	press(): Promise<unknown>
}

export interface PlacedFeedback {
	readonly id: string
	readonly feedbackId: string
	readonly options: CompanionOptionValues
	/** The result of the latest finished run; undefined until the first run finishes. */
	readonly value: JsonValue | undefined
	/** The error of the latest run, if it threw. */
	readonly error: unknown
}

export interface ModuleHost {
	readonly instance: WingInstance
	readonly status: HostStatus
	/** Every status the module reported, oldest first. */
	readonly statusHistory: readonly HostStatus[]
	readonly variables: CompanionVariableValues
	readonly variableDefinitions: CompanionVariableDefinitions
	readonly logs: readonly LogLine[]
	/** Every command the module sent the console, oldest first. */
	readonly sent: readonly SentCommand[]
	/** Options left out fall back to the definition's defaults. Runs the action's subscribe hook. */
	placeAction(actionId: string, options?: CompanionOptionValues): PlacedAction
	/** Options left out fall back to the definition's defaults. Runs the feedback once, as Companion does on placement. */
	placeFeedback(feedbackId: string, options?: CompanionOptionValues): PlacedFeedback
	/** Lets time pass in small steps, letting socket traffic through between steps, until `predicate` holds. */
	until(predicate: () => boolean, options?: UntilOptions): Promise<void>
	/** Lets `ms` of time pass, letting socket traffic through between steps. */
	advance(ms: number): Promise<void>
	/** Destroys the module instance. The Emulator is the test's to stop. */
	stop(): Promise<void>
}

export interface ModuleHostOptions {
	consolePort: number
	/** Defaults to 127.0.0.1. */
	consoleHost?: string
	/** Laid over the defaults of the module's config fields. */
	config?: Partial<WingConfig>
	/** Moves time on by `ms`: fake timers in tests, a real wait in the Live Run. */
	passTime: (ms: number) => Promise<void>
	/**
	 * Off keeps the module from broadcasting `/?` on every network, which the Live Run must not do. Tests leave it on
	 * because the detector is part of the module's startup.
	 */
	deviceDetector?: boolean
}

const STEP_MS = 10
const DEFAULT_UNTIL_TIMEOUT = 5000
const CONTROL_ID = 'bank:1'

// The module logs through one process-wide sink, so every host running at the time sees every line.
const logSinks = new Set<(line: LogLine) => void>()
let previousLogger: typeof globalThis.COMPANION_LOGGER

function addLogSink(sink: (line: LogLine) => void): () => void {
	if (logSinks.size === 0) {
		previousLogger = globalThis.COMPANION_LOGGER
		globalThis.COMPANION_LOGGER = (_source, level, message) => {
			for (const each of logSinks) each({ level, message })
		}
	}
	logSinks.add(sink)
	return () => {
		logSinks.delete(sink)
		if (logSinks.size === 0) globalThis.COMPANION_LOGGER = previousLogger
	}
}

// Actions bind `sendCommand` when the module builds them, so only the prototype sees every command.
const sendSinks = new Set<(connection: ConnectionHandler, command: SentCommand) => void>()
// eslint-disable-next-line @typescript-eslint/unbound-method -- applied to the handler below
const originalSendCommand = ConnectionHandler.prototype.sendCommand
ConnectionHandler.prototype.sendCommand = async function (this: ConnectionHandler, ...args) {
	const [address, argument] = args
	for (const sink of sendSinks) sink(this, argument === undefined ? { address } : { address, argument })
	return originalSendCommand.apply(this, args)
}

const quietDetector = {
	subscribe: (): void => {},
	unsubscribe: (): void => {},
}

/** Socket callbacks only run on a real turn of the event loop. */
async function letTrafficThrough(): Promise<void> {
	for (let i = 0; i < 3; i++) {
		await new Promise<void>((resolve) => setImmediate(resolve))
	}
}

function withDefaults(
	definition: { options: readonly { id: string; default?: unknown }[] },
	options: CompanionOptionValues,
): CompanionOptionValues {
	const defaults = Object.fromEntries(
		definition.options.filter((field) => field.default !== undefined).map((field) => [field.id, field.default]),
	) as CompanionOptionValues
	return { ...defaults, ...options }
}

interface FeedbackRecord {
	placed: { id: string; feedbackId: string; options: CompanionOptionValues }
	value: JsonValue | undefined
	error: unknown
	runs: number
	hasRun: boolean
}

/**
 * Runs the real module instance the way Companion would, keeping only what tests need to observe:
 * definitions, placed actions and feedbacks, variable values and status.
 * There is no expression engine, so option values are passed to callbacks as given.
 */
export async function startModuleHost(options: ModuleHostOptions): Promise<ModuleHost> {
	if (options.deviceDetector === false) Object.assign(WingDeviceDetectorInstance, quietDetector)

	let status: HostStatus = { status: undefined, message: null }
	const statusHistory: HostStatus[] = []
	const variables: CompanionVariableValues = {}
	let variableDefinitions: CompanionVariableDefinitions = {}
	let actionDefinitions: CompanionActionDefinitions = {}
	let feedbackDefinitions: CompanionFeedbackDefinitions = {}
	const placedActions: PlacedAction[] = []
	const placedFeedbacks: FeedbackRecord[] = []
	const logs: LogLine[] = []
	let nextId = 1

	const unsupported = (name: string) => (): never => {
		throw new Error(`The fake host does not support ${name}`)
	}

	// Definitions are looked up on every use: the module replaces them, and old ones may hold stale state.
	const actionDefinition = (actionId: string): CompanionActionDefinition => {
		const definition = actionDefinitions[actionId]
		if (!definition) throw new Error(`The module defines no action ${actionId}`)
		return definition
	}
	const feedbackDefinition = (feedbackId: string): CompanionFeedbackDefinition => {
		const definition = feedbackDefinitions[feedbackId]
		if (!definition) throw new Error(`The module defines no feedback ${feedbackId}`)
		return definition
	}

	const actionContext = {
		type: 'action' as const,
		setCustomVariableValue: unsupported('custom variables'),
	}

	const subscribeActions = (actionIds: string[], hook: 'subscribe' | 'unsubscribe'): void => {
		for (const placed of placedActions) {
			if (actionIds.length > 0 && !actionIds.includes(placed.actionId)) continue
			const definition = actionDefinition(placed.actionId)
			const info = { id: placed.id, actionId: placed.actionId, options: placed.options, controlId: CONTROL_ID }
			if ('subscribe' in definition) void definition[hook]?.(info, actionContext)
		}
	}

	const runFeedback = (record: FeedbackRecord): void => {
		const definition = feedbackDefinition(record.placed.feedbackId)
		const run = ++record.runs
		const event = {
			...record.placed,
			type: definition.type,
			controlId: CONTROL_ID,
			previousOptions: record.hasRun ? record.placed.options : null,
		}
		record.hasRun = true
		const settle = (value: JsonValue | undefined, error: unknown): void => {
			if (run !== record.runs) return
			record.value = value
			record.error = error
		}
		try {
			// The three feedback kinds share the event shape; only the result type differs.
			const callback = definition.callback as (event: unknown, context: unknown) => unknown
			Promise.resolve(callback(event, { type: 'feedback' })).then(
				(value) => settle(value as JsonValue, undefined),
				(error: unknown) => settle(undefined, error),
			)
		} catch (error) {
			settle(undefined, error)
		}
	}

	const checkFeedbacks = (matches: (record: FeedbackRecord) => boolean): void => {
		for (const record of placedFeedbacks) {
			if (matches(record)) runFeedback(record)
		}
	}

	const context: InstanceContext<WingTypes> = {
		_isInstanceContext: true,
		id: 'wing-integration',
		label: 'wing',
		upgradeScripts: [],
		saveConfig: () => {},
		updateStatus: (newStatus, message) => {
			status = { status: newStatus, message }
			statusHistory.push(status)
		},
		oscSend: unsupported('oscSend'),
		recordAction: () => {},
		setActionDefinitions: (definitions) => {
			actionDefinitions = definitions
		},
		subscribeActions: (actionIds) => subscribeActions(actionIds, 'subscribe'),
		unsubscribeActions: (actionIds) => subscribeActions(actionIds, 'unsubscribe'),
		setFeedbackDefinitions: (definitions) => {
			feedbackDefinitions = definitions
		},
		unsubscribeFeedbacks: (feedbackIds) => {
			for (const record of placedFeedbacks) {
				if (feedbackIds.length > 0 && !feedbackIds.includes(record.placed.feedbackId)) continue
				const definition = feedbackDefinition(record.placed.feedbackId)
				const info = { ...record.placed, type: definition.type, controlId: CONTROL_ID, previousOptions: null }
				void definition.unsubscribe?.(info, { type: 'feedback' })
			}
		},
		checkFeedbacks: (feedbackTypes) => checkFeedbacks((record) => feedbackTypes.includes(record.placed.feedbackId)),
		checkAllFeedbacks: () => checkFeedbacks(() => true),
		checkFeedbacksById: (feedbackIds) => checkFeedbacks((record) => feedbackIds.includes(record.placed.id)),
		setPresetDefinitions: () => {},
		setCompositeElementDefinitions: () => {},
		setVariableDefinitions: (definitions) => {
			variableDefinitions = definitions
		},
		setVariableValues: (values) => {
			Object.assign(variables, values)
		},
		getVariableValue: (variableId) => variables[variableId],
		sharedUdpSocketHandlers: new Map(),
		sharedUdpSocketJoin: unsupported('shared UDP sockets'),
		sharedUdpSocketLeave: unsupported('shared UDP sockets'),
		sharedUdpSocketSend: unsupported('shared UDP sockets'),
	}

	const removeLogSink = addLogSink((line) => logs.push(line))

	const instance = new WingInstance(context)
	const sent: SentCommand[] = []
	const sendSink = (connection: ConnectionHandler, command: SentCommand): void => {
		if (connection === instance.connection) sent.push(command)
	}
	sendSinks.add(sendSink)
	const config = {
		...withDefaults({ options: instance.getConfigFields() }, {}),
		host: options.consoleHost ?? '127.0.0.1',
		consolePort: options.consolePort,
		...options.config,
	} as WingConfig
	await instance.init(config)

	const placeAction = (actionId: string, actionOptions: CompanionOptionValues = {}): PlacedAction => {
		const placed: PlacedAction = {
			id: `action-${nextId++}`,
			actionId,
			options: withDefaults(actionDefinition(actionId), actionOptions),
			press: async () => {
				const definition = actionDefinition(actionId)
				const event = { id: placed.id, actionId, options: placed.options, controlId: CONTROL_ID, surfaceId: undefined }
				return definition.callback(event, { ...actionContext, signal: new AbortController().signal })
			},
		}
		placedActions.push(placed)
		subscribeActions([actionId], 'subscribe')
		return placed
	}

	const placeFeedback = (feedbackId: string, feedbackOptions: CompanionOptionValues = {}): PlacedFeedback => {
		const record: FeedbackRecord = {
			placed: {
				id: `feedback-${nextId++}`,
				feedbackId,
				options: withDefaults(feedbackDefinition(feedbackId), feedbackOptions),
			},
			value: undefined,
			error: undefined,
			runs: 0,
			hasRun: false,
		}
		placedFeedbacks.push(record)
		runFeedback(record)
		return {
			...record.placed,
			get value() {
				return record.value
			},
			get error() {
				return record.error
			},
		}
	}

	const advance = async (ms: number): Promise<void> => {
		for (let elapsed = 0; elapsed < ms; elapsed += STEP_MS) {
			await letTrafficThrough()
			await options.passTime(Math.min(STEP_MS, ms - elapsed))
		}
		await letTrafficThrough()
	}

	const until = async (predicate: () => boolean, untilOptions: UntilOptions = {}): Promise<void> => {
		const timeout = untilOptions.timeout ?? DEFAULT_UNTIL_TIMEOUT
		for (let elapsed = 0; ; elapsed += STEP_MS) {
			await letTrafficThrough()
			if (predicate()) return
			if (elapsed >= timeout) throw new Error(`Condition not met within ${timeout} ms`)
			await options.passTime(STEP_MS)
		}
	}

	return {
		instance,
		get status() {
			return status
		},
		statusHistory,
		variables,
		get variableDefinitions() {
			return variableDefinitions
		},
		logs,
		sent,
		placeAction,
		placeFeedback,
		until,
		advance,
		stop: async () => {
			await instance.destroy()
			// The socket reports its close a turn later, and that line belongs to this host too.
			await letTrafficThrough()
			removeLogSink()
			sendSinks.delete(sendSink)
		},
	}
}
