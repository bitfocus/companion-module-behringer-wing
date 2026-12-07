interface Hold {
	target: string
	timer: ReturnType<typeof setTimeout> | undefined
}

export class ClipHolds {
	private readonly holds = new Map<string, Hold>()
	private readonly recheck: (feedbackId: string) => void

	constructor(recheck: (feedbackId: string) => void) {
		this.recheck = recheck
	}

	/**
	 * Levels only arrive when they change, so the hold starts at the first check below the clip, not at the last one
	 * that saw it. When the hold ends, the feedback instance is rechecked.
	 * @param target the meter the feedback instance reads; a hold on another meter is dropped
	 * @returns true while clipping and for `holdMs` after
	 */
	update(feedbackId: string, target: string, clipping: boolean, holdMs: number): boolean {
		if (this.holds.get(feedbackId)?.target !== target) this.clear(feedbackId)
		const hold = this.holds.get(feedbackId)
		if (clipping) {
			clearTimeout(hold?.timer)
			this.holds.set(feedbackId, { target, timer: undefined })
			return true
		}
		if (!hold) return false
		if (hold.timer) return true
		if (holdMs <= 0) {
			this.holds.delete(feedbackId)
			return false
		}
		hold.timer = setTimeout(() => {
			this.holds.delete(feedbackId)
			this.recheck(feedbackId)
		}, holdMs)
		return true
	}

	clear(feedbackId: string): void {
		clearTimeout(this.holds.get(feedbackId)?.timer)
		this.holds.delete(feedbackId)
	}

	destroy(): void {
		for (const id of [...this.holds.keys()]) this.clear(id)
	}
}
