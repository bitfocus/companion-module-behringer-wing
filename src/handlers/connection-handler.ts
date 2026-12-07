import type { OscMessage } from 'osc'
import osc from 'osc'

import { EventEmitter } from 'events'
import type { ModuleLogger, OSCSomeArguments } from '@companion-module/base'
import { Liveness } from './liveness.js'

// The console answers the liveness probe on /*; /? is accepted too in case a firmware echoes the query's address
export const IDENTITY_ADDRESSES: ReadonlySet<string> = new Set(['/*', '/?'])

/**
 * Handles OSC UDP connection management, message sending, and event emission for the Behringer Wing module.
 * Emits 'ready', 'message', 'error' and 'close' events, plus the {@link Liveness} signals:
 * - 'alive' (recovered: boolean) when the console answers; `recovered` is true after a 'timeout'.
 * - 'timeout' when the console has gone silent.
 */
export class ConnectionHandler extends EventEmitter {
	private osc: osc.UDPPort
	private subscriptionTimer?: NodeJS.Timeout
	private subscriptionInterval: number = 9000
	private readonly liveness = new Liveness(() => this.sendProbe(), {
		alive: (recovered) => this.emit('alive', recovered),
		timeout: () => this.emit('timeout'),
	})
	private opened = false
	private logger?: ModuleLogger

	/**
	 * Create a new ConnectionHandler.
	 * @param logger Optional logger for debug/info/error output.
	 */
	constructor(logger?: ModuleLogger) {
		super()
		this.osc = new osc.UDPPort({})
		this.logger = logger
	}

	/**
	 * Open and configure the OSC UDP connection.
	 * @param localAddress Local IP address to bind.
	 * @param localPort Local port to bind.
	 * @param remoteAddress Remote IP address to connect.
	 * @param remotePort Remote port to connect.
	 */
	open(localAddress: string, localPort: number, remoteAddress: string, remotePort: number): void {
		this.logger?.info(`Opening OSC connection from ${localAddress}:${localPort} to ${remoteAddress}:${remotePort}`)
		this.osc = new osc.UDPPort({
			localAddress,
			localPort,
			remoteAddress,
			remotePort,
			broadcast: true,
			metadata: true,
		})
		this.opened = true

		this.osc.on('ready', () => {
			this.emit('ready')
			this.liveness.start()
		})

		this.osc.on('error', (err: Error) => {
			this.logger?.error(`OSC error: ${err.message}`)
			this.liveness.forgetAnswer()
			this.emit('error', err)
		})

		this.osc.on('close' as any, () => {
			this.logger?.info('OSC connection closed')
			if (this.subscriptionTimer) {
				clearInterval(this.subscriptionTimer)
				this.subscriptionTimer = undefined
			}
			this.liveness.stop()
			this.emit('close')
		})

		this.osc.on('message', (msg: OscMessage) => {
			this.liveness.heard()
			const args = msg.args as osc.MetaArgument[]
			const stringValue = args[0]?.value
			this.logger?.debug(`Received ${msg.address}: ${stringValue} (string)`)
			this.emit('message', msg)
		})

		this.osc.open()
	}

	/**
	 * Set or update the interval for sending OSC subscription commands.
	 * @param interval Interval in milliseconds
	 */
	setSubscriptionInterval(interval: number): void {
		this.logger?.info(`Setting subscription interval to ${interval} ms`)
		this.subscriptionInterval = interval
	}

	startSubscription(): void {
		this.sendSubscriptionCommand()
		this.logger?.info('Started subscription for OSC updates')
		this.subscribeForUpdates()
	}

	stopSubscription(): void {
		if (this.subscriptionTimer) {
			clearInterval(this.subscriptionTimer)
			this.subscriptionTimer = undefined
			this.logger?.info('Stopped OSC subscription updates')
		}
	}
	/**
	 * Start periodic OSC subscription updates at the given interval.
	 * @param interval Interval in milliseconds.
	 */
	private subscribeForUpdates(): void {
		this.subscriptionTimer = setInterval(() => {
			void this.sendSubscriptionCommand()
		}, this.subscriptionInterval)
	}

	private sendProbe(): void {
		try {
			this.osc.send({ address: '/?', args: [] })
		} catch {
			// A send failure surfaces as a liveness timeout.
		}
	}

	resubscribe(): void {
		this.sendSubscriptionCommand()
	}

	/**
	 * Send the OSC subscription command to the remote device.
	 */
	private sendSubscriptionCommand(): void {
		this.logger?.debug('Sending subscription command')
		this.sendCommand('/*S', undefined, undefined, true).catch(() => {})
	}

	/**
	 * Close the OSC connection and clean up resources.
	 */
	close(): void {
		this.stopSubscription()
		this.liveness.stop()
		this.osc.close()
		this.logger?.info('OSC Handler destroyed')
	}

	/**
	 * Send an OSC command with an optional argument. Sends nothing before `open()`.
	 * @param cmd OSC address string.
	 * @param argument Optional argument (number or string).
	 * @param preferFloat If true, send numbers as float (default: false).
	 */
	async sendCommand(cmd: string, argument?: number | string, preferFloat?: boolean, preventLog = false): Promise<void> {
		if (!this.opened) return
		let args: OSCSomeArguments = []
		if (typeof argument === 'number') {
			if (preferFloat) {
				args = {
					type: 'f',
					value: argument,
				}
				if (!preventLog) this.logger?.debug(`Sending OSC command: ${cmd} ${argument} (preferred float)`)
			} else {
				if (Number.isInteger(argument)) {
					args = {
						type: 'i',
						value: argument,
					}
					if (!preventLog) this.logger?.debug(`Sending OSC command: ${cmd} ${argument} (integer)`)
				} else {
					args = {
						type: 'f',
						value: argument,
					}
					if (!preventLog) this.logger?.debug(`Sending OSC command: ${cmd} ${argument} (float)`)
				}
			}
		} else if (typeof argument === 'string') {
			args = {
				type: 's',
				value: argument,
			}
			if (!preventLog) this.logger?.debug(`Sending OSC command: ${cmd} ${argument} (string)`)
		} else if (argument == undefined) {
			args = []
			if (!preventLog) this.logger?.debug(`Sending OSC command: ${cmd} (no argument)`)
		} else {
			this.logger?.error('Unsupported argument type. Command aborted.')
		}
		const command = {
			address: cmd,
			args: args,
		}
		this.osc.send(command)
		this.osc.send({ address: cmd, args: [] }) // a bit ugly, but needed to keep the desk state up to date in companion
	}
}
