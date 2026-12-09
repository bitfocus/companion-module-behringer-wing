import type osc from 'osc'
import type { FeedbackId } from '../feedbacks/index.js'
import type { DropdownChoice } from '@companion-module/base'
import type { ModelSpec } from '../models/types.js'
import { getIdLabelPair } from '../choices/utils.js'
import { stripId, stripPath } from '../paths/index.js'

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
/**
 * A change event carries only the int, which for a param that counts from 1 counts from 0. The text of the last Get
 * reply shows the offset, so the event keeps a text with it.
 */
function withShownText(previous: osc.MetaArgument[] | undefined, data: osc.MetaArgument[]): osc.MetaArgument[] {
	const [event] = data
	if (data.length !== 1 || event.type !== 'i' || !previous || previous.length < 2) return data
	const text = previous[0]
	const int = previous.at(-1)
	if (text.type !== 's' || int?.type !== 'i' || text.value.trim() === '') return data
	const offset = Number(text.value) - int.value
	if (!Number.isInteger(offset) || offset === 0) return data
	return [{ type: 's', value: String(event.value + offset) }, event]
}

export type MirrorRead = (path: string) => osc.MetaArgument | undefined

export class WingState {
	private readonly data: Map<string, osc.MetaArgument[]>
	private readonly pressStorage: Map<string, number>
	private readonly deltaStorage: Map<string, number>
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

	constructor(
		model: ModelSpec,
		private readonly mirror?: MirrorRead,
	) {
		this.data = new Map()
		this.pressStorage = new Map()
		this.deltaStorage = new Map()
		this.sceneNameToIdMap = new Map()
		this.updateNames(model)
	}

	get mirrored(): boolean {
		return this.mirror !== undefined
	}

	public get(path: string): osc.MetaArgument[] | undefined {
		const mirrored = this.mirror?.(path)
		return mirrored ? [mirrored] : this.data.get(path)
	}
	public set(path: string, data: osc.MetaArgument[]): void {
		const key = path
		if (data[0].value == '-oo') {
			data[0] = { type: 'f', value: -140 }
		}
		this.data.set(key, withShownText(this.data.get(key), data))
	}

	public forget(path: string): void {
		this.data.delete(path)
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
}

export class FeedbackPaths {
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
	/** @returns true if the feedback instance did not have this path yet */
	public add(path: string, feedbackId: string, type: FeedbackId): boolean {
		let entries = this.data.get(path)
		if (!entries) {
			entries = new Map()
			this.data.set(path, entries)
		}
		const isNew = !entries.has(feedbackId)
		entries.set(feedbackId, type)
		return isNew
	}
	public remove(path: string, feedbackId: string): void {
		const entries = this.data.get(path)
		if (entries) {
			entries.delete(feedbackId)
			if (entries.size === 0) {
				this.data.delete(path)
			}
		}
	}

	public getNeededPaths(): string[] {
		return [...new Set([...this.data.keys(), ...this.pollData])]
	}
	public addPoll(path: string): void {
		this.pollData.add(path)
	}
	public removePoll(path: string): void {
		this.pollData.delete(path)
	}
}
