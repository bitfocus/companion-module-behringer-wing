import type {
	CompanionActionDefinitionBase,
	CompanionActionDefinitionCallbackWithoutResult,
	CompanionActionDefinitionNoSubscribeHooks,
	CompanionActionDefinitionSubscribeHooks,
	CompanionActionInfo,
	CompanionOptionValues,
	ModuleLogger,
	SomeCompanionActionInputField,
	StringKeys,
} from '@companion-module/base'
import type { WingState } from '../state/index.js'
import type { WingTransitions } from '../handlers/transitions.js'
import { StateUtil } from '../state/index.js'
import { FadeDurationChoice, type FadeOptions } from '../choices/fades.js'
import * as ActionUtil from './utils.js'
import type { WithOptions } from './utils.js'
import { resolveSel, type StripParam } from '../paths/index.js'

type SendCommand = (path: string, value?: number | string, preferFloat?: boolean) => Promise<void>

type ActionDefinition<O extends CompanionOptionValues> = CompanionActionDefinitionBase<O> &
	(CompanionActionDefinitionSubscribeHooks<O> | CompanionActionDefinitionNoSubscribeHooks) &
	CompanionActionDefinitionCallbackWithoutResult<O>

// Without `learn`, a definition that takes wider options than its schema still fits it.
type ActionDefinitionWithoutLearn<O extends CompanionOptionValues> = Omit<CompanionActionDefinitionBase<O>, 'learn'> &
	(CompanionActionDefinitionSubscribeHooks<O> | CompanionActionDefinitionNoSubscribeHooks) &
	CompanionActionDefinitionCallbackWithoutResult<O>

type Fields<O extends CompanionOptionValues> = SomeCompanionActionInputField<StringKeys<O>>[]

/** Reads option `id` as a number, resolving the legacy `-oo` value. Throws if it is missing or not a number. */
export const num =
	<O extends CompanionOptionValues>(id: NoInfer<StringKeys<O>>) =>
	(event: WithOptions<O>): number =>
		ActionUtil.getNumberWithVariables(event, id)

/** Reads option `id` as a string, or '' when it is missing. */
export const str =
	<O extends CompanionOptionValues>(id: NoInfer<StringKeys<O>>) =>
	(event: WithOptions<O>): string =>
		ActionUtil.getStringWithVariables(event, id)

/** `autoSourceSwitch` → `auto source switch`, `delayOn` → `delay switch` */
function paramLabel(param: StripParam): string {
	return param.replace(/On$/, 'Switch').replace(/[A-Z]/g, (c) => ` ${c.toLowerCase()}`)
}

/**
 * Path of `param` on the strip selected in option `optionId`.
 * @returns a reader of the path, or of undefined when the selection names no strip with `param`. With `log`
 * (the default) the reader then warns on `logger`.
 */
export const stripParam =
	<O extends CompanionOptionValues>(
		param: StripParam,
		logger: ModuleLogger | undefined,
		optionId: NoInfer<StringKeys<O>>,
	) =>
	(event: WithOptions<O>, log = true): string | undefined => {
		const sel = ActionUtil.getStringWithVariables(event, optionId)
		const cmd = resolveSel(sel, param)
		if (cmd === undefined && log) logger?.warn(`${sel || 'No selection'} has no ${paramLabel(param)}, action skipped`)
		return cmd
	}

export interface Setter<O extends CompanionOptionValues> {
	name: string
	description: string
	options: Fields<O>
	/** Undefined skips the action; the reader reports why. */
	path: (event: CompanionActionInfo<O>) => string | undefined
	value: (event: CompanionActionInfo<O>) => number | string
	/** Forwarded to `sendCommand` so integral values still go out as floats. */
	preferFloat?: boolean
}

/**
 * Builds an action that resolves one path and sends one value to it.
 * The path is resolved before the value is read, so a missing value option throws after the path builder ran.
 * Sends nothing when the path is undefined.
 */
export function setter<O extends CompanionOptionValues>(send: SendCommand, s: Setter<NoInfer<O>>): ActionDefinition<O> {
	return {
		name: s.name,
		description: s.description,
		options: s.options,
		callback: async (event) => {
			const cmd = s.path(event)
			if (cmd === undefined) return
			const value = s.value(event)
			// Exact arity: callers and tests distinguish "no flag" from an explicit undefined.
			if (s.preferFloat) await send(cmd, value, true)
			else await send(cmd, value)
		},
	}
}

export interface FamilyContext {
	state: WingState
	transitions: WingTransitions
	ensureLoaded: (path: string) => void
	logger: ModuleLogger | undefined
	onStoredChange?: () => void
}

/** Keeps a value within `min`..`max`, as the console does. */
export const withinRange =
	(min: number, max: number) =>
	(value: number): number =>
		Math.min(Math.max(value, min), max)

/** The level a fader or send ends at on the console: at most +10 dB, and -oo (-144 dB) at or below -90 dB. */
export function faderLevel(db: number): number {
	return db <= -90 ? -144 : Math.min(db, 10)
}

export type FamilyRole = 'set' | 'store' | 'restore' | 'delta' | 'undo'

type SetOptions<Target extends CompanionOptionValues, Value extends CompanionOptionValues> = Partial<Target> &
	Partial<Value> &
	Partial<FadeOptions>

export interface NumericFamilyActions<
	Target extends CompanionOptionValues,
	Value extends CompanionOptionValues,
	Amount extends CompanionOptionValues,
> {
	set: ActionDefinition<SetOptions<Target, Value>>
	store: ActionDefinitionWithoutLearn<Partial<Target>>
	restore: ActionDefinitionWithoutLearn<Partial<Target> & Partial<FadeOptions>>
	delta: ActionDefinitionWithoutLearn<Partial<Target> & Partial<Amount> & Partial<FadeOptions>>
	undo: ActionDefinitionWithoutLearn<Partial<Target> & Partial<FadeOptions>>
}

// `Target` also types the Set's targets, so a Set that picks several sources widens it for the whole family.
export interface NumericFamily<
	Target extends CompanionOptionValues,
	Value extends CompanionOptionValues,
	Amount extends CompanionOptionValues,
> {
	text: Record<FamilyRole, { name: string; description: string }>
	/** Target selection fields, first in every action of the family. */
	targetOptions: Fields<Target>
	/** Replaces `targetOptions` on the Set action only. */
	setTargetOptions?: Fields<Target>
	optionsToMonitorForSubscribe: StringKeys<Target>[]
	/**
	 * Path of the event's target, or undefined to skip the action. `log` is true when running the action
	 * and false when subscribing, so invalid targets are reported once per press rather than per option change.
	 */
	path: (event: WithOptions<Partial<Target>>, log: boolean) => string | undefined
	/** Learn reads the first path. */
	setPaths?: (event: WithOptions<Partial<Target>>, log: boolean) => string[]
	/** Option id of the Set value, also the id `learn` fills in. */
	valueId: StringKeys<Value>
	/** Set value field plus its fade fields. */
	setFields: Fields<Value & FadeOptions>
	/** Adjust amount field plus its fade fields. */
	deltaFields: Fields<Amount & FadeOptions>
	deltaOptionId: StringKeys<Amount>
	/** True for dB values, so fades move like a fader rather than linearly in dB. */
	mapLinearToDb: boolean
	/** Adjust starts from at least this value, so a step up from -oo is audible. */
	floor?: number
	/** The value the console keeps when sent `value`. */
	clamp: (value: number) => number
	learn: boolean
	restoreSubscribes: boolean
}

/**
 * Builds the Set / Store / Restore / Adjust / Undo actions for one numeric parameter.
 * Store keeps the current value for a later Restore; Adjust remembers the change it made for Undo.
 * Set, Restore, Adjust and Undo fade with the event's fade options and update state immediately.
 * Restore with nothing stored warns on `ctx.logger` and sends nothing.
 * The caller places the returned definitions under its own action ids.
 */
export function numericFamily<
	Target extends CompanionOptionValues,
	Value extends CompanionOptionValues,
	Amount extends CompanionOptionValues,
>(ctx: FamilyContext, f: NumericFamily<Target, Value, Amount>): NumericFamilyActions<Target, Value, Amount> {
	const { state, transitions } = ctx
	const run = (cmd: string, event: WithOptions<Partial<FadeOptions>>, value: number): void =>
		ActionUtil.fadeTo(cmd, event, state, transitions, StateUtil.getNumberFromState(cmd, state), value, f.mapLinearToDb)

	const withPath =
		<O extends Partial<Target>>(fn: (cmd: string, event: CompanionActionInfo<O>) => void) =>
		async (event: CompanionActionInfo<O>): Promise<void> => {
			const cmd = f.path(event, true)
			if (cmd !== undefined) fn(cmd, event)
		}

	const subscription = {
		subscribe: (event: CompanionActionInfo<Partial<Target>>) => {
			const cmd = f.path(event, false)
			if (cmd !== undefined) ctx.ensureLoaded(cmd)
		},
		optionsToMonitorForSubscribe: f.optionsToMonitorForSubscribe,
	}

	const restore: ActionDefinitionWithoutLearn<Partial<Target> & Partial<FadeOptions>> = {
		...f.text.restore,
		options: [...f.targetOptions, ...FadeDurationChoice()],
		callback: withPath((cmd, event) => {
			const stored = StateUtil.getValueFromKey(cmd, state)
			if (stored === undefined) return ctx.logger?.warn(`${f.text.restore.name} skipped: nothing stored for ${cmd}`)
			run(cmd, event, stored)
			ctx.onStoredChange?.()
		}),
	}

	const setPaths =
		f.setPaths ??
		((event: WithOptions<Partial<Target>>, log: boolean) => {
			const cmd = f.path(event, log)
			return cmd === undefined ? [] : [cmd]
		})

	return {
		set: {
			...f.text.set,
			options: [...(f.setTargetOptions ?? f.targetOptions), ...f.setFields],
			callback: async (event) => {
				const value = ActionUtil.getNumberWithVariables(event, f.valueId)
				for (const cmd of setPaths(event, true)) run(cmd, event, value)
			},
			subscribe: (event) => {
				for (const cmd of setPaths(event, false)) ctx.ensureLoaded(cmd)
			},
			optionsToMonitorForSubscribe: f.optionsToMonitorForSubscribe,
			...(f.learn && {
				learn: async (event: CompanionActionInfo<SetOptions<Target, Value>>) => {
					const [cmd] = setPaths(event, false)
					if (cmd === undefined) return undefined
					// TypeScript gives an object with a computed key a string index, so it cannot see the value option.
					return { [f.valueId]: StateUtil.getNumberFromState(cmd, state) } as Partial<SetOptions<Target, Value>>
				},
			}),
		},
		store: {
			...f.text.store,
			options: [...f.targetOptions],
			callback: withPath((cmd) => {
				StateUtil.storeValueForCommand(cmd, state)
				ctx.onStoredChange?.()
			}),
			...subscription,
		},
		restore: f.restoreSubscribes ? { ...restore, ...subscription } : restore,
		delta: {
			...f.text.delta,
			options: [...f.targetOptions, ...f.deltaFields],
			callback: withPath((cmd, event) => {
				const current = StateUtil.getNumberFromState(cmd, state)
				const delta = ActionUtil.getNumberWithVariables(event, f.deltaOptionId)
				if (current === undefined) {
					state.storeDelta(cmd, 0)
					return
				}
				const start = f.floor !== undefined && current < f.floor ? f.floor : current
				const target = f.clamp(start + delta)
				state.storeDelta(cmd, target - current)
				run(cmd, event, target)
			}),
			...subscription,
		},
		undo: {
			...f.text.undo,
			options: [...f.targetOptions, ...FadeDurationChoice()],
			callback: withPath((cmd, event) => {
				const current = StateUtil.getNumberFromState(cmd, state)
				const delta = state.restoreDelta(cmd)
				if (current !== undefined) run(cmd, event, f.clamp(current - delta))
			}),
			...subscription,
		},
	}
}
