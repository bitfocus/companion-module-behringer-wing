import EventEmitter from 'events'
import type { ModelSpec } from '../models/types.js'
import type { OscMessage } from 'osc'
import type osc from 'osc'
import type { CompanionVariableDefinitions, CompanionVariableValues } from '@companion-module/base'
import debounceFn, { type DebouncedFunction } from 'debounce-fn'
import { createModuleLogger } from '@companion-module/base'
import { DefaultVariableGroups, getAllVariables, variablesByPath, type TabledVariable } from '../variables/index.js'
import { match, resolve } from '../paths/index.js'
import { IDENTITY_ADDRESSES, type ConsoleWire } from './console-session.js'
import { sceneListOf } from './state-handler.js'
import { Library } from '../commands/control.js'

// Buses have $name and $col on the console, outside the paths table since they are unchecked there. Their values
// count as the bus name and colour.
const logger = createModuleLogger('Variables')

const RE_BUS_SHOWN = /^(\/bus\/\d+\/)\$(name|col)$/
const RE_BUS_NAME = /^(\/bus\/\d+\/)(name|col)$/
const CONSOLE_NAME_PATH = '/$syscfg/consolename'

export type VariableUpdate = { name: string; value: string | number }
export class VariableHandler extends EventEmitter {
	private model: ModelSpec
	private readonly messages = new Set<OscMessage>()
	private readonly debounceUpdateVariables: DebouncedFunction<[], void>

	private variables: CompanionVariableDefinitions = {}
	private readonly byPath: Map<string, TabledVariable[]>
	/** Variables of the groups left out, whose values are never set */
	private leftOut = new Set<string>()
	private scenes: string[] = []
	private activeScene = 0

	constructor(
		model: ModelSpec,
		private readonly wire: ConsoleWire,
		updateRate?: number,
	) {
		super()
		this.model = model
		this.byPath = variablesByPath(getAllVariables(model))

		const rate = updateRate ?? 1000
		this.debounceUpdateVariables = debounceFn(
			() => {
				this.updateVariables()
				this.messages.clear()
			},
			{
				wait: rate,
				maxWait: rate,
				before: false,
				after: true,
			},
		)
	}

	/**
	 * Define the variables of the given groups, replacing all earlier definitions.
	 * Emits 'create-variables' with the definitions. Later updates skip the variables of the groups left out.
	 * @param groups variable groups to define, by default those that are not opt-in
	 */
	setupVariables(groups: readonly string[] = DefaultVariableGroups): void {
		logger.info('Setting up variables')
		const vars = getAllVariables(this.model, groups)
		this.variables = Object.fromEntries(vars.map((v) => [v.variableId, { name: v.name }]))
		this.leftOut = new Set(
			getAllVariables(this.model)
				.map((v) => v.variableId)
				.filter((id) => !(id in this.variables)),
		)

		logger.info(`Defined ${Object.keys(this.variables).length} variables`)
		this.emit('create-variables', this.variables)
	}

	loadAll(read: (path: string) => osc.MetaArgument | undefined, deskIp: string): void {
		const variables: CompanionVariableValues = {}
		for (const [path, tabled] of this.byPath) {
			const arg = read(path.replace(RE_BUS_NAME, '$1$$$2')) ?? read(path)
			if (arg === undefined) continue
			for (const { variableId, format } of tabled) {
				if (variableId in this.variables) variables[variableId] = format(arg.value as number | string, arg.type)
			}
		}
		this.activeScene = Number(read(Library.activeSceneIndex)?.value ?? 0)
		const name = read(CONSOLE_NAME_PATH)?.value
		for (const { name: id, value } of [
			{ name: 'desk_ip', value: deskIp },
			...(typeof name === 'string' ? [{ name: 'desk_name', value: name }] : []),
			...this.sceneNameUpdates(),
		]) {
			if (id in this.variables) variables[id] = value
		}
		this.emit('update-variables', variables)
	}

	clear(paths: readonly string[]): void {
		const gone = new Set(paths)
		for (const message of this.messages) if (gone.has(message.address)) this.messages.delete(message)
		const variables: CompanionVariableValues = {}
		for (const path of paths) {
			for (const { variableId } of this.byPath.get(path) ?? []) {
				if (variableId in this.variables) variables[variableId] = undefined
			}
		}
		if (Object.keys(variables).length > 0) this.emit('update-variables', variables)
	}

	updateVariables(): void {
		const messages = [...this.messages]
		if (messages.length === 0) {
			return
		}

		const updates: VariableUpdate[] = []
		for (const message of messages) {
			const path = message.address
			const args = message.args as osc.MetaArgument[]
			// The last argument has the native type in Get replies and events alike, so numbers stay numbers
			const native = args[args.length - 1]
			const value = native?.value

			const result =
				this.updateTabledVariables(path, value as number | string, native?.type) ??
				this.updateDeskVariables(path, value)

			if (result) {
				updates.push(...result)
			}

			const scenes = sceneListOf(message)
			if (scenes) this.scenes = scenes
			if (path === Library.activeSceneIndex) this.activeScene = Number(value)
			if (scenes || path === Library.activeSceneIndex) updates.push(...this.sceneNameUpdates())
		}
		const lastMessage = messages.findLast((message) => !IDENTITY_ADDRESSES.has(message.address))
		if (lastMessage) {
			updates.push(...this.updateStatusVariables(lastMessage.address, (lastMessage.args as osc.MetaArgument[])[0]))
		}
		const variables: CompanionVariableValues = {}
		for (const { name, value } of updates) {
			if (name === undefined || value === undefined || this.leftOut.has(name)) continue
			variables[name] = value
		}
		this.emit('update-variables', variables)
	}

	private updateTabledVariables(path: string, value: number | string, type?: string): VariableUpdate[] | undefined {
		if (this.regetShownValue(path)) return []
		const tabled = this.byPath.get(path) ?? this.byPath.get(path.replace(RE_BUS_SHOWN, '$1$2'))
		return tabled?.map(({ variableId, format }) => ({ name: variableId, value: format(value, type) }))
	}

	/**
	 * Only $name and $col hold the values of a strip linked to its source. Re-get them, because the console's event for
	 * them after an OSC Set is unreliable.
	 * @returns whether `path` is a name or colour that has a shown value; gets the shown value
	 */
	private regetShownValue(path: string): boolean {
		const hit = match(path)
		if (hit?.type !== 'strip' || (hit.param !== 'name' && hit.param !== 'color')) return false
		const shown = resolve(hit.strip, hit.param === 'name' ? 'shownName' : 'shownColor')
		if (shown === undefined) return false
		this.wire.get(shown)
		return true
	}

	private sceneNameUpdates(): VariableUpdate[] {
		return [
			{ name: 'previous_scene_name', value: this.scenes[this.activeScene - 2] ?? '' },
			{ name: 'next_scene_name', value: this.scenes[this.activeScene] ?? '' },
		]
	}

	private updateDeskVariables(path: string, value: unknown): VariableUpdate[] | undefined {
		if (path === CONSOLE_NAME_PATH && typeof value === 'string') return [{ name: 'desk_name', value }]
		if (!IDENTITY_ADDRESSES.has(path) || typeof value !== 'string' || !value.startsWith('WING,')) return
		const [, ip, name] = value.split(',')
		return [
			{ name: 'desk_ip', value: ip },
			{ name: 'desk_name', value: name },
		]
	}

	private updateStatusVariables(path: string, arg: osc.MetaArgument | undefined): VariableUpdate[] {
		const raw = arg?.value as unknown
		// OSC blobs (Uint8Array) and missing arguments are no valid variable values
		const value = typeof raw === 'number' || typeof raw === 'string' ? raw : ''
		return [
			{ name: 'last_msg_received_timestamp', value: Date.now() },
			{ name: 'last_msg_path', value: path },
			{ name: 'last_msg_value', value },
		]
	}

	processMessage(msgs: ReadonlySet<OscMessage>): void {
		msgs.forEach((msg) => this.messages.add(msg))
		this.debounceUpdateVariables()
	}

	/**
	 * Drop the messages still waiting for the next variable update, so no update or re-get follows.
	 */
	destroy(): void {
		this.debounceUpdateVariables.cancel()
		this.messages.clear()
	}
}
