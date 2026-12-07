import { WingModel } from '../models/types.js'
import type { DeskContext } from '../desk-context.js'
import { FeedbackId } from '../feedbacks/utils.js'

export type ConnectionState = 'connected' | 'connecting' | 'wrong-model'

export class ConnectionStatus {
	private answering = false
	private expected: WingModel | undefined
	private reported: WingModel | undefined

	constructor(private readonly desk: Pick<DeskContext, 'recheck'>) {}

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
		if (this.state !== before) this.desk.recheck(FeedbackId.ConnectionState)
	}
}

/** The full console reports `ngc-full`, `wing` or `wing-bk`. */
function consoleModel(name: string): WingModel {
	if (name.includes('compact')) return WingModel.Compact
	if (name.includes('rack')) return WingModel.Rack
	return WingModel.Full
}
