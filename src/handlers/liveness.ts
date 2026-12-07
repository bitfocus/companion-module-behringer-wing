const PROBE_INTERVAL_MS = 2000
const SILENCE_TIMEOUT_MS = 5000

export interface LivenessSignals {
	alive(recovered: boolean): void
	timeout(): void
}

type State = 'waiting' | 'alive' | 'timed-out'

export class Liveness {
	private probeTimer?: NodeJS.Timeout
	private silenceTimer?: NodeJS.Timeout
	private state: State = 'waiting'

	constructor(
		private readonly sendProbe: () => void,
		private readonly signals: LivenessSignals,
	) {}

	start(): void {
		this.stop()
		this.state = 'waiting'
		this.sendProbe()
		this.probeTimer = setInterval(() => this.sendProbe(), PROBE_INTERVAL_MS)
		this.armSilenceTimer()
	}

	stop(): void {
		clearInterval(this.probeTimer)
		clearTimeout(this.silenceTimer)
		this.probeTimer = undefined
		this.silenceTimer = undefined
	}

	heard(): void {
		if (this.probeTimer === undefined) return
		this.armSilenceTimer()
		if (this.state === 'alive') return
		const recovered = this.state === 'timed-out'
		this.state = 'alive'
		this.signals.alive(recovered)
	}

	forgetAnswer(): void {
		if (this.state === 'alive') this.state = 'waiting'
	}

	private armSilenceTimer(): void {
		clearTimeout(this.silenceTimer)
		this.silenceTimer = setTimeout(() => {
			this.silenceTimer = undefined
			this.state = 'timed-out'
			this.signals.timeout()
		}, SILENCE_TIMEOUT_MS)
	}
}
