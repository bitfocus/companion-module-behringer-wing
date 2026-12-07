import { mergeMeterStrips, meterVariableIds, type MeterStrip } from './plan.js'

export interface MeterWatchersOptions {
	request(strips: MeterStrip[]): void
	recheck(...feedbackIds: string[]): void
	/** @returns the level in dB as the meter variables hold it, or undefined before the first meter packet */
	level(variableId: string): number | undefined
}

export type DeskMeters = Pick<MeterWatchers, 'watch' | 'level'>

export class MeterWatchers {
	private readonly watched = new Map<string, MeterStrip>()
	private readonly options: MeterWatchersOptions

	constructor(options: MeterWatchersOptions) {
		this.options = options
	}

	/** Replaces the strip one feedback instance watches; undefined stops it watching. */
	watch(feedbackId: string, strip: MeterStrip | undefined): void {
		const before = this.watched.get(feedbackId)
		if (before?.kind === strip?.kind && before?.index === strip?.index) return
		if (strip) this.watched.set(feedbackId, strip)
		else this.watched.delete(feedbackId)
		this.options.request(this.strips())
	}

	strips(): MeterStrip[] {
		return mergeMeterStrips([[...this.watched.values()]])
	}

	level(variableId: string): number | undefined {
		return this.options.level(variableId)
	}

	levelsChanged(variableIds: Iterable<string>): void {
		const changed = new Set(variableIds)
		const ids = [...this.watched]
			.filter(([, strip]) => meterVariableIds(strip).some((id) => changed.has(id)))
			.map(([feedbackId]) => feedbackId)
		if (ids.length > 0) this.options.recheck(...ids)
	}

	recheckAll(): void {
		if (this.watched.size > 0) this.options.recheck(...this.watched.keys())
	}
}
