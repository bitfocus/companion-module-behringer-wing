const MAX_INTERVALS = 4
// The longest delay time any FX model accepts; a longer pause means the user started over
const RESET_GAP_MS = 3000
// Short enough to read as a beat at any tempo, long enough for a surface to show it
const FLASH_MS = 120
// Faster beats would re-check feedbacks every few ms, and no surface could show them anyway
const MIN_BLINK_PERIOD_MS = 100

/** Range in milliseconds of the TIME parameter, for each FX model that has one */
export const DELAY_TIME_RANGES: ReadonlyMap<string, { min: number; max: number }> = new Map([
	['ST-DL', { min: 1, max: 3000 }],
	['DEL/REV', { min: 1, max: 3000 }],
	['TAP-DL', { min: 1, max: 2000 }],
	['TAPE-DL', { min: 60, max: 650 }],
])

interface Beat {
	feedbackIds: Set<string>
	periodMs: number
	/** A moment the beat started; later beats follow every `periodMs` */
	anchor: number
	timer?: NodeJS.Timeout
}

/**
 * Tap tempo timing and the beat that tempo feedbacks blink to, per FX slot.
 * Lives as long as the module instance, so rebuilt action and feedback definitions share it.
 */
export class TapTempo {
	private readonly tapsBySlot = new Map<number, number[]>()
	private readonly lastTapBySlot = new Map<number, number>()
	private readonly beats = new Map<number, Beat>()

	/**
	 * @param recheck Called with the ids of the feedbacks whose value just changed.
	 */
	constructor(private readonly recheck: (feedbackIds: string[]) => void) {}

	/**
	 * Record a tap on an FX slot and move that slot's beat to it.
	 *
	 * @returns The average of the last up to four intervals in ms, or undefined after the first tap of a measurement.
	 * Side effect: feedbacks blinking on the slot switch on now.
	 */
	tap(fx: number, now = Date.now()): number | undefined {
		const previous = this.tapsBySlot.get(fx) ?? []
		const isNewMeasurement = previous.length === 0 || now - previous[previous.length - 1] > RESET_GAP_MS
		const taps = [...(isNewMeasurement ? [] : previous), now].slice(-(MAX_INTERVALS + 1))
		this.tapsBySlot.set(fx, taps)
		this.lastTapBySlot.set(fx, now)

		const beat = this.beats.get(fx)
		if (beat) {
			beat.anchor = now
			this.schedule(beat, now)
			this.recheck([...beat.feedbackIds])
		}
		return taps.length < 2 ? undefined : (taps[taps.length - 1] - taps[0]) / (taps.length - 1)
	}

	/**
	 * Tell whether a feedback on an FX slot is in its flash, and keep the slot's timer running for it.
	 *
	 * @param periodMs The slot's delay time; undefined when it has none or it is unknown, which stops the feedback.
	 * @returns True during the first {@link FLASH_MS} ms of each beat, capped to half the beat; always true for a beat
	 * shorter than {@link MIN_BLINK_PERIOD_MS} ms.
	 * Side effect: starts the slot's timer, which calls `recheck` at every switch, or stops it when nothing is left on the slot.
	 */
	isOn(fx: number, feedbackId: string, periodMs: number | undefined, now = Date.now()): boolean {
		if (periodMs === undefined || periodMs <= 0) {
			this.release(fx, feedbackId)
			return false
		}
		if (periodMs < MIN_BLINK_PERIOD_MS) {
			this.release(fx, feedbackId)
			return true
		}
		let beat = this.beats.get(fx)
		if (!beat) {
			beat = { feedbackIds: new Set(), periodMs, anchor: this.lastTapBySlot.get(fx) ?? now }
			this.beats.set(fx, beat)
		}
		beat.feedbackIds.add(feedbackId)
		if (beat.periodMs !== periodMs || !beat.timer) {
			beat.periodMs = periodMs
			this.schedule(beat, now)
		}
		return this.position(beat, now) < flashMs(periodMs)
	}

	/**
	 * Stop following an FX slot for a feedback; the slot's timer stops with its last feedback.
	 */
	release(fx: number, feedbackId: string): void {
		const beat = this.beats.get(fx)
		if (!beat) return
		beat.feedbackIds.delete(feedbackId)
		if (beat.feedbackIds.size > 0) return
		clearTimeout(beat.timer)
		this.beats.delete(fx)
	}

	/** Stop all timers, for when the module shuts down. */
	stopAll(): void {
		for (const beat of this.beats.values()) clearTimeout(beat.timer)
		this.beats.clear()
	}

	private position(beat: Beat, now: number): number {
		return (((now - beat.anchor) % beat.periodMs) + beat.periodMs) % beat.periodMs
	}

	private schedule(beat: Beat, now: number): void {
		clearTimeout(beat.timer)
		const position = this.position(beat, now)
		const flash = flashMs(beat.periodMs)
		const delay = position < flash ? flash - position : beat.periodMs - position
		beat.timer = setTimeout(() => {
			const at = Date.now()
			this.schedule(beat, at)
			this.recheck([...beat.feedbackIds])
		}, delay)
	}
}

function flashMs(periodMs: number): number {
	return Math.min(FLASH_MS, periodMs / 2)
}
