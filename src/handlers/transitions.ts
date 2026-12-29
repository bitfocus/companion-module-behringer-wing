import { createModuleLogger } from '@companion-module/base'
import { Easing } from '../easings.js'
import type { DeskContext } from '../desk-context.js'
import { FeedbackId } from '../feedbacks/utils.js'

const logger = createModuleLogger('Actions')

const FADER_OFF_DB = -144

/** How long after a set the console's report may still lag behind it, in ms. */
export const SETTLE_TIME = 500

/** The last move of a path: where it is now and where it ends. Both are the same once it is done. */
export interface Move {
	position: number
	target: number
}

export interface TransitionInfo {
	steps: number[]
}

/**
 * Manages and executes OSC-based transitions (fades) for the Behringer Wing.
 */
export class WingTransitions {
	private readonly transitions: Map<string, TransitionInfo>
	private readonly moves = new Map<string, Move & { at: number }>()
	private fadeUpdateRate: number

	private tickInterval: NodeJS.Timeout | undefined

	constructor(private readonly desk: Pick<DeskContext, 'osc' | 'recheck'>) {
		this.transitions = new Map()
		this.fadeUpdateRate = 50
	}

	/**
	 * Set the update rate for transition ticks.
	 * @param rate Update interval in milliseconds.
	 */
	public setUpdateRate(rate: number): void {
		this.fadeUpdateRate = rate
	}

	/** @param path The faded path, or undefined for any path. */
	public isRunning(path?: string): boolean {
		return path === undefined ? this.transitions.size > 0 : this.transitions.has(path)
	}

	/**
	 * For a path whose value the console reports late or elsewhere, so that quick presses add up.
	 * @returns the move of `path` that is running or ended less than SETTLE_TIME ago
	 */
	public recentMove(path: string): Move | undefined {
		const move = this.moves.get(path)
		if (!move) return undefined
		if (!this.isRunning(path) && Date.now() - move.at >= SETTLE_TIME) {
			this.moves.delete(path)
			return undefined
		}
		return { position: move.position, target: move.target }
	}

	/**
	 * Stop all running transitions and clear timers.
	 */
	public stopAll(): void {
		const hadFades = this.transitions.size > 0
		for (const path of this.transitions.keys()) {
			const move = this.moves.get(path)
			if (move) move.target = move.position
		}
		this.transitions.clear()
		if (hadFades) this.desk.recheck(FeedbackId.FadeRunning)

		if (this.tickInterval) {
			clearInterval(this.tickInterval)
			delete this.tickInterval
		}
	}

	/**
	 * Run a single tick of all pending transitions.
	 */
	private runTick(): void {
		const completedPaths: string[] = []
		for (const [path, info] of this.transitions.entries()) {
			const newValue = info.steps.shift()
			if (newValue !== undefined) {
				this.desk.osc.set(path, newValue, { float: true })
				const move = this.moves.get(path)
				if (move) Object.assign(move, { position: newValue, at: Date.now() })
			}
			if (info.steps.length === 0) {
				completedPaths.push(path)
			}
		}

		// Remove any completed transitions
		for (const path of completedPaths) {
			this.transitions.delete(path)
		}
		if (completedPaths.length > 0) this.desk.recheck(FeedbackId.FadeRunning)

		// If nothing is left, stop the timer
		if (this.transitions.size === 0) {
			this.stopAll()
		}
	}

	/**
	 * Schedule a transition between two values using an OSC command.
	 * @param path The command to execute the transition with
	 * @param from Value to start the transition from
	 * @param to Value to end the transition with
	 * @param duration Duration of the transition
	 * @param algorithm The fade-curve to use for the transition
	 * @param curve The easing to use for the transition start and end
	 */
	public run(
		path: string,
		from: number | undefined,
		to: number,
		duration: number,
		algorithm?: Easing.algorithm,
		curve?: Easing.curve,
		mapLinearToDb?: boolean,
	): void {
		const interval = this.fadeUpdateRate
		const stepCount = Math.ceil(duration / interval)

		if (stepCount <= 1 || typeof from !== 'number') {
			if (this.transitions.delete(path)) this.desk.recheck(FeedbackId.FadeRunning)
			this.desk.osc.set(path, to, { float: true })
			this.moves.set(path, { position: to, target: to, at: Date.now() })
		} else {
			this.moves.set(path, { position: from, target: to, at: Date.now() })
			// Map the transition in dB to a linear scale (=linear fader movement)
			if (mapLinearToDb != false) {
				from = dbToFloat(from)
				to = dbToFloat(to)
			}
			const diff = to - from
			const steps: number[] = []

			const easing = Easing.getEasing(algorithm, curve)
			for (let i = 1; i <= stepCount; i++) {
				const fraction = easing(i / stepCount)
				if (mapLinearToDb == false) {
					steps.push(from + diff * fraction)
				} else {
					steps.push(floatToDb(from + diff * fraction)) // map back to dB
				}
			}

			this.transitions.set(path, { steps })
			this.desk.recheck(FeedbackId.FadeRunning)

			// Start the tick if not already running
			if (!this.tickInterval) {
				this.tickInterval = setInterval(() => this.runTick(), this.fadeUpdateRate)
			}
		}
	}
}

/**
 * Converts a fader position in float to the value of that fader in dB
 * @param f Fader position between 0.0 and 1.0
 * @returns Value of the fader position in dB
 */
function floatToDb(f: number): number {
	if (f > 1.0 || f < 0.0) {
		// Eased steps can overshoot the range, so this is not a warning
		logger.debug(`Illegal value for fader float ([0.0, 1.0]) = ${f}`)
	}
	if (f >= 0.5) {
		return f * 40 - 30
	} else if (f >= 0.25) {
		return f * 80 - 50
	} else if (f >= 0.0625) {
		return f * 160 - 70
	} else if (f >= 0.0) {
		return f * 480 - 90
	} else {
		return FADER_OFF_DB
	}
}

/**
 * Converts a fader value in dB to a fader position
 * @param d A value of a fader in dB
 * @returns The fader position between 0.0 and 1.0
 */
function dbToFloat(d: number): number {
	if (d > 10 || d < -144) {
		logger.warn(`Illegal value for fader ([-144 10]) = ${d}`)
	}

	let f: number
	if (d <= -90) {
		f = 0
	} else if (d < -60) {
		f = (d + 90) / 480
	} else if (d < -30) {
		f = (d + 70) / 160
	} else if (d < -10) {
		f = (d + 50) / 80
	} else if (d <= 10) {
		f = (d + 30) / 40
	} else {
		f = 1
	}
	return f
}
