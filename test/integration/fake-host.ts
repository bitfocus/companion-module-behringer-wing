import type { EventEmitter } from 'node:events'
import { vi } from 'vitest'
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
import type { WingConfig } from '../../src/config.ts'
import type { WingTypes } from '../../src/types.ts'
import { NativePort } from '../../src/native/native-port.ts'

export interface HostStatus {
	status: InstanceStatus | undefined
	message: string | null
}

export interface LogLine {
	level: string
	message: string
}

export interface UntilOptions {
	/** Time allowed before giving up, in ms; fake time when fake timers are on. */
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
	/** How often the feedback ran, placement included. */
	readonly runs: number
	/** Takes the feedback off its button, running its unsubscribe hook, as Companion does. */
	remove(): void
}

export interface FakeHost {
	readonly instance: WingInstance
	/** The current session's socket, for faking socket events. Throws before the module opens one. */
	readonly socket: EventEmitter
	readonly status: HostStatus
	/** Every status the module reported, oldest first. */
	readonly statusHistory: readonly HostStatus[]
	readonly variables: CompanionVariableValues
	readonly variableDefinitions: CompanionVariableDefinitions
	readonly actionDefinitions: CompanionActionDefinitions
	readonly feedbackDefinitions: CompanionFeedbackDefinitions
	readonly logs: readonly LogLine[]
	/** Options left out fall back to the definition's defaults. Runs the action's subscribe hook. */
	placeAction(actionId: string, options?: CompanionOptionValues): PlacedAction
	/** Options left out fall back to the definition's defaults. Runs the feedback once, as Companion does on placement. */
	placeFeedback(feedbackId: string, options?: CompanionOptionValues): PlacedFeedback
	/** Advances time in small steps, letting socket traffic through between steps, until `predicate` holds. */
	until(predicate: () => boolean, options?: UntilOptions): Promise<void>
	/** Advances time by `ms`, letting socket traffic through between steps. */
	advance(ms: number): Promise<void>
	/**
	 * In native mode, waits until the module has every change event the console sent so far: actions read the Console
	 * Mirror at once, where an OSC Get would queue behind the events. Does nothing in OSC mode.
	 */
	catchUp(): Promise<void>
	/** Destroys the module instance. The Emulator is the test's to stop. */
	stop(): Promise<void>
}

export interface FakeHostOptions {
	consolePort: number
	nativePort?: number
	/** Laid over the defaults of the module's config fields. */
	config?: Partial<WingConfig>
}

export const suiteProtocol = process.env.WING_SUITE_PROTOCOL === 'native' ? 'native' : 'osc'

const STEP_MS = 10
const DEFAULT_UNTIL_TIMEOUT = 5000
const CONTROL_ID = 'bank:1'

/**
 * Fakes the timers the module and the Emulator use, but leaves the event loop's own hooks
 * (`setImmediate`, `nextTick`, microtasks) real, so UDP traffic still flows while fake time stands still.
 */
export function useIntegrationTimers(): void {
	vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] })
}

/** Socket callbacks only run on a real turn of the event loop. */
async function letTrafficThrough(): Promise<void> {
	for (let i = 0; i < 3; i++) {
		await new Promise<void>((resolve) => setImmediate(resolve))
	}
}

// Against a real console the module runs on real timers, so time passes by itself.
async function passTime(ms: number): Promise<void> {
	if (vi.isFakeTimers()) await vi.advanceTimersByTimeAsync(ms)
	else await new Promise<void>((resolve) => setTimeout(resolve, ms))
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
export async function startFakeHost(options: FakeHostOptions): Promise<FakeHost> {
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
		checkFeedbacks: (feedbackTypes: string[]) =>
			checkFeedbacks((record) => feedbackTypes.includes(record.placed.feedbackId)),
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

	const previousLogger = globalThis.COMPANION_LOGGER
	globalThis.COMPANION_LOGGER = (_source, level, message) => {
		logs.push({ level, message })
	}

	const instance = new WingInstance(context)
	const config = {
		...withDefaults({ options: instance.getConfigFields() }, {}),
		host: '127.0.0.1',
		consolePort: options.consolePort,
		// The Emulator serves meters on its own port, which only the meter tests pass in
		disableMeterVariables: true,
		...(suiteProtocol === 'native' && {
			protocol: 'native',
			meterPort: options.nativePort,
		}),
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
			get runs() {
				return record.runs
			},
			remove: () => {
				placedFeedbacks.splice(placedFeedbacks.indexOf(record), 1)
				const definition = feedbackDefinition(feedbackId)
				const info = { ...record.placed, type: definition.type, controlId: CONTROL_ID, previousOptions: null }
				void definition.unsubscribe?.(info, { type: 'feedback' })
			},
		}
	}

	const advance = async (ms: number): Promise<void> => {
		for (let elapsed = 0; elapsed < ms; elapsed += STEP_MS) {
			await letTrafficThrough()
			await passTime(Math.min(STEP_MS, ms - elapsed))
		}
		await letTrafficThrough()
	}

	const until = async (predicate: () => boolean, untilOptions: UntilOptions = {}): Promise<void> => {
		const timeout = untilOptions.timeout ?? DEFAULT_UNTIL_TIMEOUT
		for (let elapsed = 0; ; elapsed += STEP_MS) {
			await letTrafficThrough()
			if (predicate()) return
			if (elapsed >= timeout) throw new Error(`Condition not met within ${timeout} ms`)
			await passTime(STEP_MS)
		}
	}

	const catchUp = async (): Promise<void> => {
		const port = instance.session?.port
		if (!(port instanceof NativePort)) return
		let answered = false
		port.send({ address: '/?', args: [] })
		void port.whenAnswered().then(() => (answered = true))
		await until(() => answered)
	}

	return {
		instance,
		get socket() {
			const port = instance.session?.port
			if (!port) throw new Error('The module has no socket open')
			return port as unknown as EventEmitter
		},
		get status() {
			return status
		},
		statusHistory,
		variables,
		get variableDefinitions() {
			return variableDefinitions
		},
		get actionDefinitions() {
			return actionDefinitions
		},
		get feedbackDefinitions() {
			return feedbackDefinitions
		},
		logs,
		placeAction,
		placeFeedback,
		until,
		advance,
		catchUp,
		stop: async () => {
			await instance.destroy()
			globalThis.COMPANION_LOGGER = previousLogger
		},
	}
}
