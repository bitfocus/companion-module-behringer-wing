import type { ModuleLogger } from '@companion-module/base'
import type { WingConfig } from '../config.js'
import { Easing } from '../easings.js'
import type { InstanceBaseExt } from '../types.js'

export interface TransitionInfo {
	steps: number[]
}

/**
 * Manages and executes OSC-based transitions (fades) for the Behringer Wing.
 */
export class WingTransitions {
	private readonly transitions: Map<string, TransitionInfo>
	private readonly instance: InstanceBaseExt<WingConfig>
	private fadeUpdateRate: number

	private tickInterval: NodeJS.Timeout | undefined

	/**
	 * Create a new WingTransitions manager.
	 * @param instance Module instance for OSC communication.
	 * @param onChange Called after a fade starts, ends, is replaced or is cancelled.
	 */
	constructor(
		instance: InstanceBaseExt<WingConfig>,
		private readonly onChange: () => void,
	) {
		this.transitions = new Map()
		this.instance = instance
		this.fadeUpdateRate = 50
	}

	/**
	 * Set the update rate for transition ticks.
	 * @param rate Update interval in milliseconds.
	 */
	public setUpdateRate(rate: number): void {
		this.fadeUpdateRate = rate
	}

	/**
	 * Send an OSC command with an optional argument.
	 * @param cmd OSC address string.
	 * @param arg Optional argument.
	 */
	private sendOsc(cmd: string, arg?: string | number): void {
		if (this.instance.config.host) {
			this.instance.connection!.sendCommand(cmd, arg, true).catch(() => {})
		}
	}

	/**
	 * Tell whether a fade is running.
	 * @param path The faded path, or undefined for any path.
	 */
	public isRunning(path?: string): boolean {
		return path === undefined ? this.transitions.size > 0 : this.transitions.has(path)
	}

	/**
	 * Stop all running transitions and clear timers.
	 */
	public stopAll(): void {
		const hadFades = this.transitions.size > 0
		this.transitions.clear()
		if (hadFades) this.onChange()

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
				this.sendOsc(path, newValue)
			}
			if (info.steps.length === 0) {
				completedPaths.push(path)
			}
		}

		// Remove any completed transitions
		for (const path of completedPaths) {
			this.transitions.delete(path)
		}
		if (completedPaths.length > 0) this.onChange()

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
			if (this.transitions.delete(path)) this.onChange()
			this.sendOsc(path, to)
		} else {
			// Map the transition in dB to a linear scale (=linear fader movement)
			if (mapLinearToDb != false) {
				from = dbToFloat(from, this.instance.logger)
				to = dbToFloat(to, this.instance.logger)
			}
			const diff = to - from
			const steps: number[] = []

			const easing = Easing.getEasing(algorithm, curve)
			for (let i = 1; i <= stepCount; i++) {
				const fraction = easing(i / stepCount)
				if (mapLinearToDb == false) {
					steps.push(from + diff * fraction)
				} else {
					steps.push(floatToDb(from + diff * fraction, this.instance.logger)) // map back to dB
				}
			}

			this.transitions.set(path, { steps })
			this.onChange()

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
 * @param logger Module logger
 * @returns Value of the fader position in dB
 */
function floatToDb(f: number, logger?: ModuleLogger): number {
	if (f > 1.0 || f < 0.0) {
		// Eased steps can overshoot the range, so this is not a warning
		logger?.debug(`Illegal value for fader float ([0.0, 1.0]) = ${f}`)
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
		return Number.NEGATIVE_INFINITY
	}
}

/**
 * Converts a fader value in dB to a fader position
 * @param d A value of a fader in dB
 * @param logger Module logger
 * @returns The fader position between 0.0 and 1.0
 */
function dbToFloat(d: number, logger?: ModuleLogger): number {
	if (d > 10 || d < -144) {
		logger?.warn(`Illegal value for fader ([-144 10]) = ${d}`)
	}

	let f: number
	if (d < -60) {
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
