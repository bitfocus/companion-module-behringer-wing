import EventEmitter from 'events'
import type { ModelSpec } from '../models/types.js'
import type { OscMessage } from 'osc'
import type osc from 'osc'
import type { CompanionVariableDefinitions, CompanionVariableValues, OSCMetaArgument } from '@companion-module/base'
import * as ActionUtil from '../actions/utils.js'
import debounceFn, { type DebouncedFunction } from 'debounce-fn'
import type { ModuleLogger } from '@companion-module/base'
import { AllVariableGroups, getAllVariables } from '../variables/index.js'
import { IO } from '../commands/io.js'
import { match, resolve, type PathMatch, type Strip } from '../paths/index.js'

const RE_USB = /^\/(rec|play)\/(\$?\w+)$/
const RE_SD = /^\/cards\/wlive\/(\d)\/(\$?\w+)\/(\$?\w+)$/
const RE_TALKBACK = /^\/cfg\/talk\/(A|B)\/(B|MX|M)(\d+)$/
const RE_GPIO = /^\/\$ctl\/gpio\/(\d+)\/\$state$/
const RE_CONTROL = /^\/\$ctl\/(lib|\$stat)\/(\$?\w+)/
/** Variable id prefix of a strip, such as `ch1` */
function stripVariablePrefix(strip: Strip): string {
	return `${strip.kind}${strip.index}`
}

/**
 * Buses have $name and $col on the console, outside the table since they are unchecked there. Their values count as
 * the bus name and colour.
 */
function matchBusShownValue(path: string): PathMatch | undefined {
	if (!path.startsWith('/bus/')) return undefined
	const shown = path.lastIndexOf('/$')
	if (shown < 0) return undefined
	const hit = match(`${path.slice(0, shown)}/${path.slice(shown + 2)}`)
	return hit?.type === 'strip' && (hit.param === 'name' || hit.param === 'color') ? hit : undefined
}

// The console answers on /*; /? is accepted too in case a firmware echoes the query's address
const IDENTITY_ADDRESSES = new Set(['/*', '/?'])

export type VariableUpdate = { name: string; value: string | number }
export class VariableHandler extends EventEmitter {
	private model: ModelSpec
	private readonly messages = new Set<OscMessage>()
	private readonly debounceUpdateVariables: DebouncedFunction<[], void>
	private logger: ModuleLogger | undefined

	private variables: CompanionVariableDefinitions = {}
	/** Variables of the groups left out, whose values are never set */
	private leftOut = new Set<string>()

	constructor(model: ModelSpec, updateRate?: number, logger?: ModuleLogger) {
		super()
		this.model = model
		this.logger = logger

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
	 * @param groups variable groups to define, all by default
	 */
	setupVariables(groups: readonly string[] = AllVariableGroups): void {
		this.logger?.info('Setting up variables')
		const vars = getAllVariables(this.model, groups)
		this.variables = Object.fromEntries(vars.map((v) => [v.variableId, { name: v.name }]))
		this.leftOut = new Set(
			getAllVariables(this.model)
				.map((v) => v.variableId)
				.filter((id) => !(id in this.variables)),
		)

		this.logger?.info(`Defined ${Object.keys(this.variables).length} variables`)
		this.emit('create-variables', this.variables)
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
				this.updateStripVariables(path, value as number | string) ??
				this.updateUsbVariables(path, native) ??
				this.updateSdVariables(path, native) ??
				this.updateTalkbackVariables(path, native) ??
				this.updateGpioVariables(path, value as number) ??
				this.updateControlVariables(path, native) ??
				this.updateIoVariables(path, native) ??
				this.updateDeskVariables(path, value)

			if (result) {
				updates.push(...result)
			}
		}
		const lastMessage = messages[messages.length - 1]
		updates.push(...this.updateStatusVariables(lastMessage.address, (lastMessage.args as osc.MetaArgument[])[0]))
		const variables: CompanionVariableValues = {}
		for (const { name, value } of updates) {
			if (name === undefined || value === undefined || this.leftOut.has(name)) continue
			variables[name] = value
		}
		this.emit('update-variables', variables)
	}

	private updateStripVariables(path: string, value: number | string): VariableUpdate[] | undefined {
		const hit = match(path) ?? matchBusShownValue(path)
		if (hit?.type === 'send') {
			const src = stripVariablePrefix(hit.src)
			const dest = stripVariablePrefix(hit.dest)
			// The console lists a send from each bus to itself, which does nothing
			if (src === dest) return []
			const name = `${src}_${dest}`
			if (hit.leaf === 'on') return [{ name: `${name}_mute`, value: Number(!(value == 1)) }]
			if (hit.leaf === 'lvl') return [{ name: `${name}_level`, value: this.formatLevel(value as number) }]
			if (hit.leaf === 'pan') return [{ name: `${name}_pan`, value: Math.round(this.round(value as number, 0)) }]
			if (hit.leaf === 'plink') return [{ name: `${name}_pan_link`, value: Number(value) }]
			if (hit.leaf === 'pon') return [{ name: `${name}_pre_always_on`, value: Number(value) }]
			return []
		}
		if (hit?.type !== 'strip') return

		const { strip } = hit
		const id = stripVariablePrefix(strip)
		switch (hit.param) {
			case 'name':
			case 'color': {
				// Only $name and $col hold the values of a strip linked to its source. Re-get them, because the console's
				// event for them after an OSC Set is unreliable.
				const shown = resolve(strip, hit.param === 'name' ? 'shownName' : 'shownColor')
				if (shown !== undefined) {
					this.emit('send', shown)
					return []
				}
				return hit.param === 'name' ? this.nameUpdate(id, value) : this.colorUpdate(id, value)
			}
			case 'shownName':
				return this.nameUpdate(id, value)
			case 'shownColor':
				return this.colorUpdate(id, value)
			case 'gain':
				return [{ name: `${id}_gain`, value: this.round(value as number, 1) }]
			case 'phantom':
				return [{ name: `${id}_phantom`, value }]
			case 'mute':
				return [{ name: `${id}_mute`, value }]
			case 'fader':
				return [{ name: `${id}_level`, value: this.formatLevel(value as number) }]
			case 'effectiveFader':
				return [{ name: `${id}_effective_level`, value: this.formatLevel(value as number) }]
			case 'pan':
				return [{ name: `${id}_pan`, value: Math.round(this.round(value as number, 0)) }]
		}
		return
	}

	private nameUpdate(id: string, value: number | string): VariableUpdate[] {
		return [{ name: `${id}_name`, value }]
	}

	private colorUpdate(id: string, value: number | string): VariableUpdate[] {
		// The console's int counts from 0, its display and the colour choices of the actions from 1
		return [{ name: `${id}_color`, value: (value as number) + 1 }]
	}

	private formatLevel(value: number): number | string {
		const rounded = this.round(value, 1)
		return rounded > -140 ? rounded : '-oo'
	}

	private updateUsbVariables(path: string, args: OSCMetaArgument): VariableUpdate[] | undefined {
		const match = path.match(RE_USB)
		if (!match) {
			return
		}
		const direction = match[1]
		const command = match[2]
		if (direction == 'rec') {
			if (command == '$time') {
				const seconds = args.value as number
				const totalSeconds = seconds.toString()
				const totalMinutes = Math.floor(seconds / 60)
					.toString()
					.padStart(3, '0')
				const remainderSeconds = (seconds % 60).toString().padStart(2, '0')
				const hours = Math.floor(seconds / 3600)
					.toString()
					.padStart(2, '0')
				const minutesWithinHour = Math.floor((seconds % 3600) / 60)
					.toString()
					.padStart(2, '0')
				const secondsWithinMinute = (seconds % 60).toString().padStart(2, '0')
				return [
					{ name: 'usb_record_time_ss', value: totalSeconds },
					{ name: 'usb_record_time_mm_ss', value: `${totalMinutes}:${remainderSeconds}` },
					{ name: 'usb_record_time_hh_mm_ss', value: `${hours}:${minutesWithinHour}:${secondsWithinMinute}` },
				]
			} else if (command == '$actfile') {
				const filename = args.value as string
				return [{ name: 'usb_record_path', value: filename }]
			} else if (command == '$actstate') {
				const state = args.value as string
				return [{ name: 'usb_record_state', value: state }]
			}
		} else if (direction == 'play') {
			if (command == '$pos') {
				const seconds = args.value as number
				const totalSeconds = seconds.toString()
				const totalMinutes = Math.floor(seconds / 60)
					.toString()
					.padStart(3, '0')
				const remainderSeconds = (seconds % 60).toString().padStart(2, '0')
				const hours = Math.floor(seconds / 3600)
					.toString()
					.padStart(2, '0')
				const minutesWithinHour = Math.floor((seconds % 3600) / 60)
					.toString()
					.padStart(2, '0')
				const secondsWithinMinute = (seconds % 60).toString().padStart(2, '0')
				return [
					{ name: 'usb_play_pos_ss', value: totalSeconds },
					{ name: 'usb_play_pos_mm_ss', value: `${totalMinutes}:${remainderSeconds}` },
					{ name: 'usb_play_pos_hh_mm_ss', value: `${hours}:${minutesWithinHour}:${secondsWithinMinute}` },
				]
			} else if (command == '$total') {
				const seconds = args.value as number
				const totalSeconds = seconds.toString()
				const totalMinutes = Math.floor(seconds / 60)
					.toString()
					.padStart(3, '0')
				const remainderSeconds = (seconds % 60).toString().padStart(2, '0')
				const hours = Math.floor(seconds / 3600)
					.toString()
					.padStart(2, '0')
				const minutesWithinHour = Math.floor((seconds % 3600) / 60)
					.toString()
					.padStart(2, '0')
				const secondsWithinMinute = (seconds % 60).toString().padStart(2, '0')
				return [
					{ name: 'usb_play_total_ss', value: totalSeconds },
					{ name: 'usb_play_total_mm_ss', value: `${totalMinutes}:${remainderSeconds}` },
					{ name: 'usb_play_total_hh_mm_ss', value: `${hours}:${minutesWithinHour}:${secondsWithinMinute}` },
				]
			} else if (command == '$actfile') {
				const filename = args.value as string
				return [{ name: 'usb_play_path', value: filename }]
			} else if (command == '$actstate') {
				const state = args.value as string
				return [{ name: 'usb_play_state', value: state }]
			} else if (command == '$song') {
				const song = args.value as string
				return [{ name: 'usb_play_name', value: song }]
			} else if (command == '$album') {
				const album = args.value as string
				return [{ name: 'usb_play_directory', value: album }]
			} else if (command == '$actlist') {
				const playlist = args.value as string
				return [{ name: 'usb_play_playlist', value: playlist }]
			} else if (command == '$actidx') {
				const index = args.value as number
				return [{ name: 'usb_play_playlist_index', value: index }]
			} else if (command == 'repeat') {
				const repeat = args.value as number
				return [{ name: 'usb_play_repeat', value: repeat }]
			}
		}
		return
	}

	private updateSdVariables(path: string, args: OSCMetaArgument): VariableUpdate[] | undefined {
		// Check for SD link status first
		if (path === '/cards/wlive/$actlink' || path === '/cards/wlive/sdlink') {
			const linkStatus = args.value as string
			return [{ name: 'wlive_link_status', value: linkStatus }]
		}

		const match = path.match(RE_SD)

		if (!match) {
			return
		}
		const card = match[1]
		const command = match[2]
		const subcommand = match[3]

		if (command == '$stat') {
			if (subcommand == 'state') {
				let state = args.value as string
				if (state == 'PPAUSE') {
					state = 'PAUSE'
				}
				return [{ name: `wlive_${card}_state`, value: state }]
			} else if (subcommand == 'sdstate') {
				const state = args.value as string
				return [{ name: `wlive_${card}_sdstate`, value: state }]
			} else if (subcommand == 'sdsize') {
				const state = args.value as number
				return [{ name: `wlive_${card}_sdsize`, value: state }]
			} else if (subcommand == 'markers') {
				const state = args.value as number
				return [{ name: `wlive_${card}_marker_total`, value: state }]
			} else if (subcommand == 'markerpos') {
				const state = args.value as number
				return [{ name: `wlive_${card}_marker_current`, value: state }]
			} else if (subcommand == 'sessions') {
				const state = args.value as number
				return [{ name: `wlive_${card}_session_total`, value: state }]
			} else if (subcommand == 'sessionpos') {
				const state = args.value as number
				return [{ name: `wlive_${card}_session_current`, value: state }]
			} else if (subcommand == 'markerlist') {
				const state = args.value as string
				return [{ name: `wlive_${card}_marker_time`, value: state }]
			} else if (subcommand == 'etime') {
				const seconds = Math.floor((args.value as number) / 1000)
				const totalSeconds = seconds.toString()
				const totalMinutes = Math.floor(seconds / 60)
					.toString()
					.padStart(3, '0')
				const remainderSeconds = (seconds % 60).toString().padStart(2, '0')
				const hours = Math.floor(seconds / 3600)
					.toString()
					.padStart(2, '0')
				const minutesWithinHour = Math.floor((seconds % 3600) / 60)
					.toString()
					.padStart(2, '0')
				const secondsWithinMinute = (seconds % 60).toString().padStart(2, '0')
				return [
					{ name: `wlive_${card}_pos_ss`, value: totalSeconds },
					{ name: `wlive_${card}_pos_mm_ss`, value: `${totalMinutes}:${remainderSeconds}` },
					{
						name: `wlive_${card}_pos_hh_mm_ss`,
						value: `${hours}:${minutesWithinHour}:${secondsWithinMinute}`,
					},
				]
			} else if (subcommand == 'sessionlen') {
				const seconds = Math.floor((args.value as number) / 1000)
				const totalSeconds = seconds.toString()
				const totalMinutes = Math.floor(seconds / 60)
					.toString()
					.padStart(3, '0')
				const remainderSeconds = (seconds % 60).toString().padStart(2, '0')
				const hours = Math.floor(seconds / 3600)
					.toString()
					.padStart(2, '0')
				const minutesWithinHour = Math.floor((seconds % 3600) / 60)
					.toString()
					.padStart(2, '0')
				const secondsWithinMinute = (seconds % 60).toString().padStart(2, '0')
				return [
					{ name: `wlive_${card}_session_len_ss`, value: totalSeconds },
					{ name: `wlive_${card}_session_len_mm_ss`, value: `${totalMinutes}:${remainderSeconds}` },
					{
						name: `wlive_${card}_session_len_hh_mm_ss`,
						value: `${hours}:${minutesWithinHour}:${secondsWithinMinute}`,
					},
				]
			} else if (subcommand == 'sdfree') {
				const seconds = Math.floor((args.value as number) / 1000)
				const totalSeconds = seconds.toString()
				const totalMinutes = Math.floor(seconds / 60)
					.toString()
					.padStart(3, '0')
				const remainderSeconds = (seconds % 60).toString().padStart(2, '0')
				const hours = Math.floor(seconds / 3600)
					.toString()
					.padStart(2, '0')
				const minutesWithinHour = Math.floor((seconds % 3600) / 60)
					.toString()
					.padStart(2, '0')
				const secondsWithinMinute = (seconds % 60).toString().padStart(2, '0')
				return [
					{ name: `wlive_${card}_sdfree_ss`, value: totalSeconds },
					{ name: `wlive_${card}_sdfree_mm_ss`, value: `${totalMinutes}:${remainderSeconds}` },
					{
						name: `wlive_${card}_sdfree_hh_mm_ss`,
						value: `${hours}:${minutesWithinHour}:${secondsWithinMinute}`,
					},
				]
			}
			return
		}
		return
	}

	private updateTalkbackVariables(path: string, args: OSCMetaArgument): VariableUpdate[] | undefined {
		const match = path.match(RE_TALKBACK)
		if (!match) {
			return
		}

		const talkback = match[1].toLowerCase()
		let destination
		if (match[2] == 'B') {
			destination = 'bus'
		} else if (match[2] == 'MX') {
			destination = 'mtx'
		} else if (match[2] == 'M') {
			destination = 'main'
		} else {
			return
		}
		const num = match[3]

		return [{ name: `talkback_${talkback}_${destination}${num}_assign`, value: args.value as number }]
	}

	private updateGpioVariables(path: string, value: number): VariableUpdate[] | undefined {
		const match = path.match(RE_GPIO)
		if (!match) {
			return
		}

		const gpio = match[1]
		return [{ name: `gpio${gpio}`, value }]
	}

	private updateControlVariables(path: string, args: OSCMetaArgument): VariableUpdate[] | undefined {
		const pathMatch = path.match(RE_CONTROL)
		if (!pathMatch) return

		const command = pathMatch[1]
		const subcommand = pathMatch[2]
		if (command == 'lib') {
			if (subcommand === '$actshow') {
				const fullShowPath = String(args.value)
				const showMatch = fullShowPath.match(/([^/\\]+)(?=\.show$)/)
				const showname = showMatch?.[1] ?? 'N/A'
				return [
					{ name: 'active_show_path', value: fullShowPath },
					{ name: 'active_show_name', value: showname },
				]
			} else if (subcommand === '$actidx') {
				const index = Number(args.value)
				return this.updateShowControlVariables(index)
			} else if (subcommand === '$active') {
				const fullScenePath = String(args.value)
				const sceneMatch = fullScenePath.match(/([^/\\]+)[/\\]([^/\\]+)\..*$/)
				const scene = sceneMatch?.[2] ?? 'N/A'
				const parent = sceneMatch?.[1] ?? 'N/A'
				return [
					{ name: 'active_scene_name', value: scene },
					{ name: 'active_scene_folder', value: parent },
				]
			}
			return
		} else if (command === '$stat') {
			if (subcommand === 'sof') {
				let index = Number(args.value)
				if (args.type === 'i') {
					// recieved an int, which start at 0 instead of -1
					index = index - 1
				}
				return [
					{ name: 'sof_mode_index', value: index },
					{ name: 'sof_mode_string', value: ActionUtil.getStringFromStripIndex(index) },
				]
			} else if (subcommand === 'selidx') {
				const index = ActionUtil.getStripIndexFromSelidx(args)
				return [
					{ name: 'sel_index', value: index },
					{ name: 'sel_string', value: ActionUtil.getStringFromStripIndex(index) },
				]
			}
			return
		}
		return
	}

	private updateShowControlVariables(index: number): VariableUpdate[] {
		// const nameMap = self.state.sceneNameToIdMap

		const previous_number = index > 0 ? index - 1 : index
		const next_number = index + 1
		return [
			{ name: 'previous_scene_number', value: previous_number },
			{ name: 'active_scene_number', value: index },
			{ name: 'next_scene_number', value: next_number },
		]
		// const next_number = index < nameMap.size - 1 ? index + 1 : index

		// TODO: find a way to re-implement this nicely
		// function getKeyByValue(map: Map<string, number>, value: number): string | undefined {
		//     for (const [key, val] of map.entries()) {
		//         if (val === value) return key
		//     }
		//     return undefined
		// }

		// const nextName = getKeyByValue(nameMap, index + 1)
		// const currentName = getKeyByValue(nameMap, index)
		// const prevName = getKeyByValue(nameMap, index - 1)
		// this.emit('update-variable', 'previous_scene_name', prevName as string)
		// this.emit('update-variable', 'active_scene_name', currentName as string)
		// this.emit('update-variable', 'next_scene_name', nextName as string)
	}

	private updateIoVariables(path: string, arg: OSCMetaArgument): VariableUpdate[] | undefined {
		const altsw = IO.altSwitch
		if (path !== altsw) return

		let isMain = false
		const raw = arg?.value as unknown
		if (typeof raw === 'number') {
			// Wing: 0=Main, 1=Alt
			isMain = raw === 0
		} else if (typeof raw === 'string') {
			const s = raw.trim().toLowerCase()
			if (s === 'main') isMain = true
			else if (s === 'alt') isMain = false
			else if (s === '0') isMain = true
			else if (s === '1') isMain = false
			else {
				const n = Number.parseFloat(s)
				if (!Number.isNaN(n)) isMain = n === 0
			}
		}

		return [{ name: 'main_alt_status', value: isMain ? 'Main' : 'Alt' }]
	}

	private updateDeskVariables(path: string, value: unknown): VariableUpdate[] | undefined {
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

	processMessage(msgs: Set<OscMessage>): void {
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

	round(num: number, precision: number): number {
		return Math.round(num * Math.pow(10, precision)) / Math.pow(10, precision)
	}
}
