import type osc from 'osc'
import type WingInstance from '../index.js'
import type { FeedbackId } from '../feedbacks/index.js'
import type { DropdownChoice } from '@companion-module/base'
import type { ModelSpec } from '../models/types.js'
import { getIdLabelPair } from '../choices/utils.js'
import * as Commands from '../commands/index.js'
import { stripId, stripPath } from '../paths/index.js'
import { getAllVariables } from '../variables/index.js'
import { loadedVariableGroups } from '../config.js'
import type { ConnectionHandler } from '../handlers/connection-handler.js'
import { WLive } from '../commands/cards.js'
import { Desk, Library } from '../commands/control.js'
import { IO } from '../commands/io.js'
import { Player, Recorder } from '../commands/usbplayer.js'

type SendCommand = ConnectionHandler['sendCommand']

// Sends fail once the connection is closed, which ends the startup requests anyway
function startupSender(connection: ConnectionHandler): SendCommand {
	return async (...args) => connection.sendCommand(...args).catch(() => {})
}

type NameChoices = {
	channels: DropdownChoice[]
	auxes: DropdownChoice[]
	busses: DropdownChoice[]
	matrices: DropdownChoice[]
	mains: DropdownChoice[]
	dcas: DropdownChoice[]
	mutegroups: DropdownChoice[]
	scenes: DropdownChoice[]
}

type Names = {
	channels: string[]
	auxes: string[]
	busses: string[]
	matrices: string[]
	mains: string[]
	dcas: string[]
	mutegroups: string[]
	scenes: string[]
}
export class WingState implements IStoredChannelSubject {
	private readonly data: Map<string, osc.MetaArgument[]>
	private readonly pressStorage: Map<string, number>
	private readonly deltaStorage: Map<string, number>
	private storedChannel: number
	private readonly prefetchTimers = new Set<NodeJS.Timeout>()
	namedChoices: NameChoices = {
		channels: [],
		auxes: [],
		busses: [],
		matrices: [],
		mains: [],
		dcas: [],
		mutegroups: [],
		scenes: [],
	}

	names: Names = {
		channels: [],
		auxes: [],
		busses: [],
		matrices: [],
		mains: [],
		dcas: [],
		mutegroups: [],
		scenes: [],
	}

	sceneNameToIdMap: Map<string, number>

	constructor(model: ModelSpec) {
		this.data = new Map()
		this.pressStorage = new Map()
		this.deltaStorage = new Map()
		this.storedChannel = 1
		this.sceneNameToIdMap = new Map()
		this.updateNames(model)
	}

	// StoredChannelSubject
	private observers: IStoredChannelObserver[] = []

	attach(observer: IStoredChannelObserver): void {
		if (!this.observers.includes(observer)) {
			this.observers.push(observer)
		}
	}
	detach(observer: IStoredChannelObserver): void {
		const observerIndex = this.observers.indexOf(observer)
		if (observerIndex !== -1) {
			this.observers.splice(observerIndex, 1)
		}
	}

	notify(): void {
		for (const observer of this.observers) {
			observer.storedChannelChanged()
		}
	}

	public get(path: string): osc.MetaArgument[] | undefined {
		return this.data.get(path)
	}
	public set(path: string, data: osc.MetaArgument[]): void {
		const key = path
		if (data[0].value == '-oo') {
			data[0] = { type: 'f', value: -140 }
		}
		this.data.set(key, data)
	}

	public setPressValue(path: string, value: number): void {
		this.pressStorage.set(path, value)
	}
	public peekPressValue(path: string): number | undefined {
		return this.pressStorage.get(path)
	}
	public popPressValue(path: string): number | undefined {
		const val = this.pressStorage.get(path)
		if (val !== undefined) this.pressStorage.delete(path)
		return val
	}

	public storeDelta(path: string, delta: number): void {
		this.deltaStorage.set(path, delta)
	}

	public restoreDelta(path: string): number {
		const delta = this.deltaStorage.get(path)
		this.deltaStorage.delete(path)
		return delta ?? 0
	}

	private getRealName(key: string): string | undefined {
		const name = this.get(key)?.[0]?.value as string
		return name
	}

	private getNameForChoice(
		index: number,
		id: string,
		nameKey: string,
		defaultName: string,
		short_name: string,
	): DropdownChoice {
		const realName = this.getRealName(nameKey)
		const label = realName ? `${short_name}${index} - ${realName}` : `${defaultName} ${index}`
		return getIdLabelPair(id, label)
	}

	public updateNames(model: ModelSpec): void {
		// Reset cached name arrays to avoid unbounded growth between updates
		this.names = {
			channels: [],
			auxes: [],
			busses: [],
			matrices: [],
			mains: [],
			dcas: [],
			mutegroups: [],
			scenes: [],
		}

		this.namedChoices.channels = []
		for (let ch = 1; ch <= model.channels; ch++) {
			this.names.channels.push(this.getRealName(stripPath({ kind: 'ch', index: ch }, 'shownName')) ?? `Channel ${ch}`)
			this.namedChoices.channels.push(
				this.getNameForChoice(
					ch,
					stripId({ kind: 'ch', index: ch }),
					stripPath({ kind: 'ch', index: ch }, 'shownName'),
					'Channel',
					'CH',
				),
			)
		}

		this.namedChoices.auxes = []
		for (let aux = 1; aux <= model.auxes; aux++) {
			this.names.auxes.push(this.getRealName(stripPath({ kind: 'aux', index: aux }, 'shownName')) ?? `Aux ${aux}`)
			this.namedChoices.auxes.push(
				this.getNameForChoice(
					aux,
					stripId({ kind: 'aux', index: aux }),
					stripPath({ kind: 'aux', index: aux }, 'shownName'),
					'Aux',
					'A',
				),
			)
		}

		this.namedChoices.busses = []
		for (let bus = 1; bus <= model.busses; bus++) {
			this.names.busses.push(this.getRealName(stripPath({ kind: 'bus', index: bus }, 'name')) ?? `Bus ${bus}`)
			this.namedChoices.busses.push(
				this.getNameForChoice(
					bus,
					stripId({ kind: 'bus', index: bus }),
					stripPath({ kind: 'bus', index: bus }, 'name'),
					'Bus',
					'B',
				),
			)
		}

		this.namedChoices.matrices = []
		for (let matrix = 1; matrix <= model.matrices; matrix++) {
			this.names.matrices.push(
				this.getRealName(stripPath({ kind: 'mtx', index: matrix }, 'shownName')) ?? `Matrix ${matrix}`,
			)
			this.namedChoices.matrices.push(
				this.getNameForChoice(
					matrix,
					stripId({ kind: 'mtx', index: matrix }),
					stripPath({ kind: 'mtx', index: matrix }, 'shownName'),
					'Matrix',
					'MX',
				),
			)
		}

		this.namedChoices.mains = []
		for (let main = 1; main <= model.mains; main++) {
			this.names.mains.push(this.getRealName(stripPath({ kind: 'main', index: main }, 'shownName')) ?? `Main ${main}`)
			this.namedChoices.mains.push(
				this.getNameForChoice(
					main,
					stripId({ kind: 'main', index: main }),
					stripPath({ kind: 'main', index: main }, 'shownName'),
					'Main',
					'M',
				),
			)
		}

		this.namedChoices.dcas = []
		for (let dca = 1; dca <= model.dcas; dca++) {
			this.names.dcas.push(this.getRealName(stripPath({ kind: 'dca', index: dca }, 'name')) ?? `DCA ${dca}`)
			this.namedChoices.dcas.push(
				this.getNameForChoice(
					dca,
					stripId({ kind: 'dca', index: dca }),
					stripPath({ kind: 'dca', index: dca }, 'name'),
					'DCA',
					'DCA',
				),
			)
		}

		this.namedChoices.mutegroups = []
		for (let mgrp = 1; mgrp <= model.mutegroups; mgrp++) {
			this.names.mutegroups.push(
				this.getRealName(stripPath({ kind: 'mgrp', index: mgrp }, 'name')) ?? `Mute Group ${mgrp}`,
			)
			this.namedChoices.mutegroups.push(
				this.getNameForChoice(
					mgrp,
					stripId({ kind: 'mgrp', index: mgrp }),
					stripPath({ kind: 'mgrp', index: mgrp }, 'name'),
					'Mute Group',
					'MGRP',
				),
			)
		}
	}

	public requestNames(self: WingInstance): void {
		const model = self.model
		self.logger?.info('Requesting all names...')
		const sendCommand = startupSender(self.connection!)

		for (let ch = 1; ch <= model.channels; ch++) {
			void sendCommand(stripPath({ kind: 'ch', index: ch }, 'shownName'))
		}
		for (let aux = 1; aux <= model.auxes; aux++) {
			void sendCommand(stripPath({ kind: 'aux', index: aux }, 'shownName'))
		}
		for (let bus = 1; bus <= model.busses; bus++) {
			void sendCommand(stripPath({ kind: 'bus', index: bus }, 'name'))
		}
		for (let mtx = 1; mtx <= model.matrices; mtx++) {
			void sendCommand(stripPath({ kind: 'mtx', index: mtx }, 'shownName'))
		}
		for (let main = 1; main <= model.mains; main++) {
			void sendCommand(stripPath({ kind: 'main', index: main }, 'shownName'))
		}
		for (let dca = 1; dca <= model.dcas; dca++) {
			void sendCommand(stripPath({ kind: 'dca', index: dca }, 'name'))
		}
		for (let mgrp = 1; mgrp <= model.mutegroups; mgrp++) {
			void sendCommand(stripPath({ kind: 'mgrp', index: mgrp }, 'name'))
		}
	}

	/**
	 * Request the values of the variables in the groups not skipped from the console, in timed chunks.
	 * Also requests the desk status and the scene list, which the module needs regardless of the groups.
	 * Cancels the chunks of a prefetch still running, so two runs never overlap.
	 * @param self The module instance, whose connection sends the requests and whose config sets the chunking and skipped groups.
	 */
	public async requestAllVariables(self: WingInstance): Promise<void> {
		const model = self.model
		const sendCommand = startupSender(self.connection!)

		this.cancelVariableRequests()
		const groups = loadedVariableGroups(self.config)
		const vars = getAllVariables(model, groups)

		const chunkSize = self.config.startupVariableRequestChunkSize ?? 500
		const chunkWait = self.config.startupVariableRequestChunkWait ?? 100
		const chunks = Math.ceil(vars.length / chunkSize)
		for (let c = 0; c < chunks; c++) {
			const wait = c * chunkWait
			const varChunk = vars.slice(c * chunkSize, (c + 1) * chunkSize)
			const timer = setTimeout(() => {
				this.prefetchTimers.delete(timer)
				for (const v of varChunk) {
					const p = v.path
					if (p === undefined) continue
					void sendCommand(p, undefined, undefined, true)
				}
			}, wait)
			this.prefetchTimers.add(timer)
		}
		// Separate Stuff
		// TODO: eventually this should be unified in the main variable definitions
		// Desk/system status
		void sendCommand(IO.altSwitch)

		// Trigger library content listing (includes $scenes list)
		void sendCommand(Library.node, '?')

		if (groups.includes('show-control')) {
			// Control Status: Sends on Fader mode and Selected strip
			void sendCommand(Desk.sendsOnFader)
			void sendCommand(Desk.selectedIndex)

			// Control Library: Active show/scene
			void sendCommand(Library.activeShowName)
			void sendCommand(Library.activeSceneIndex)
			void sendCommand(Library.activeSceneName)
		}

		if (groups.includes('usb')) this.requestUsbVariables(sendCommand)
		if (groups.includes('wlive')) this.requestWliveVariables(sendCommand)
	}

	private requestUsbVariables(sendCommand: SendCommand): void {
		void sendCommand(Player.activeState)
		void sendCommand(Player.activeFile)
		void sendCommand(Player.position)
		void sendCommand(Player.totalTime)
		void sendCommand(Player.repeat)

		void sendCommand(Recorder.activeState)
		void sendCommand(Recorder.activeFile)
		void sendCommand(Recorder.time)
	}

	private requestWliveVariables(sendCommand: SendCommand): void {
		void sendCommand(WLive.actLink)
		void sendCommand(WLive.sdLink)

		for (let card = 1; card <= 2; card++) {
			void sendCommand(Commands.Cards.WLiveCardState(card))
			void sendCommand(Commands.Cards.WLiveCardSDState(card))
			void sendCommand(Commands.Cards.WLiveCardSDSize(card))
			void sendCommand(Commands.Cards.WLiveCardMarkers(card))
			void sendCommand(Commands.Cards.WLiveCardMarkerPosition(card))
			void sendCommand(Commands.Cards.WLiveCardSessions(card))
			void sendCommand(Commands.Cards.WLiveCardSessionPosition(card))
			void sendCommand(Commands.Cards.WLiveCardMarkerList(card))
			void sendCommand(Commands.Cards.WLiveCardETime(card))
			void sendCommand(Commands.Cards.WLiveCardSessionLength(card))
			void sendCommand(Commands.Cards.WLiveCardSDFree(card))
		}
	}

	/**
	 * Drop the variable requests of a prefetch that are not sent yet.
	 */
	public cancelVariableRequests(): void {
		this.prefetchTimers.forEach((timer) => clearTimeout(timer))
		this.prefetchTimers.clear()
	}

	public setStoredChannel(channel: number): void {
		this.storedChannel = channel
		this.notify()
	}

	public getStoredChannel(): number {
		return this.storedChannel
	}
}

export class WingSubscriptions {
	private readonly data: Map<string, Map<string, FeedbackId>>
	private readonly pollData: Set<string>

	constructor() {
		this.data = new Map()
		this.pollData = new Set()
	}

	public getFeedbacks(path: string): FeedbackId[] {
		const entries = this.data.get(path)
		if (entries) {
			return Array.from(new Set(entries.values()))
		} else {
			return []
		}
	}
	/**
	 * Subscribe a feedback instance to a path.
	 * @returns true if the feedback instance was not yet subscribed to this path
	 */
	public subscribe(path: string, feedbackId: string, type: FeedbackId): boolean {
		let entries = this.data.get(path)
		if (!entries) {
			entries = new Map()
			this.data.set(path, entries)
		}
		const isNew = !entries.has(feedbackId)
		entries.set(feedbackId, type)
		return isNew
	}
	public unsubscribe(path: string, feedbackId: string): void {
		const entries = this.data.get(path)
		if (entries) {
			entries.delete(feedbackId)
			if (entries.size === 0) {
				this.data.delete(path)
			}
		}
	}

	public getPollPaths(): string[] {
		return Array.from(this.pollData)
	}
	public subscribePoll(path: string): void {
		this.pollData.add(path)
	}
	public unsubscribePoll(path: string): void {
		this.pollData.delete(path)
	}
}

interface IStoredChannelSubject {
	attach(observer: IStoredChannelObserver): void
	detach(observer: IStoredChannelObserver): void
	notify(): void
}

export interface IStoredChannelObserver {
	storedChannelChanged(): void
}
