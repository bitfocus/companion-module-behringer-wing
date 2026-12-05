import { WingModel } from '../models/types.js'

export type ConnectionState = 'connected' | 'connecting' | 'wrong-model'

/**
 * Whether the module talks to the console, and to the console model it is configured for.
 */
export class ConnectionStatus {
	private answering = false
	private expected: WingModel | undefined
	private reported: WingModel | undefined

	/**
	 * @param changed Called whenever {@link state} changes.
	 */
	constructor(private readonly changed: () => void) {}

	get state(): ConnectionState {
		if (!this.answering) return 'connecting'
		return this.reported !== undefined && this.reported !== this.expected ? 'wrong-model' : 'connected'
	}

	/**
	 * Start over for a new connection: not answering yet, no console model known.
	 * @param expected The configured console model.
	 */
	reset(expected: WingModel): void {
		this.update(() => {
			this.expected = expected
			this.answering = false
			this.reported = undefined
		})
	}

	/** Record whether the console currently answers. */
	setAnswering(answering: boolean): void {
		this.update(() => (this.answering = answering))
	}

	/**
	 * Take the console model from the console's identity reply; other strings are ignored.
	 * @param identity The reply to `/?`: `WING,<ip>,<name>,<model>,<serial>,<firmware>`.
	 */
	reportIdentity(identity: string): void {
		if (!identity.startsWith('WING,')) return
		const model = consoleModel(identity.split(',')[3] ?? '')
		this.update(() => (this.reported = model))
	}

	private update(apply: () => void): void {
		const before = this.state
		apply()
		if (this.state !== before) this.changed()
	}
}

/** The full console reports `ngc-full`, `wing` or `wing-bk`. */
function consoleModel(name: string): WingModel {
	if (name.includes('compact')) return WingModel.Compact
	if (name.includes('rack')) return WingModel.Rack
	return WingModel.Full
}
