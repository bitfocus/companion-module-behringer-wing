import type { OscMessage } from 'osc'
import osc from 'osc'
import { createModuleLogger } from '@companion-module/base'
import { IDENTITY_ADDRESSES } from './console-session.js'

const logger = createModuleLogger('OSC Forwarder')

export class OscForwarder {
	private port: osc.UDPPort | undefined

	setup(enabled: boolean | undefined, host?: string, port?: number): void {
		this.close()

		if (!enabled || !host || !port) {
			return
		}

		logger.info(`Setting up OSC forwarder to ${host}:${port}`)
		try {
			this.port = new osc.UDPPort({
				localAddress: '0.0.0.0',
				localPort: 0,
				metadata: true,
				remoteAddress: host,
				remotePort: port,
			})

			this.port.on('error', (err: Error): void => {
				logger.warn(`OSC Forwarder Error: ${err.message}`)
			})

			this.port.open()
			logger.info(`OSC forwarding enabled to ${host}:${port}`)
		} catch (err: any) {
			logger.error(`Failed to setup OSC forwarder: ${err?.message ?? err}`)
		}
	}

	send(message: OscMessage): void {
		if (IDENTITY_ADDRESSES.has(message.address)) return
		try {
			this.port?.send(message)
		} catch (err: any) {
			logger.warn(`OSC forward send failed: ${err?.message ?? err}`)
		}
	}

	close(): void {
		if (this.port) {
			try {
				this.port.close()
			} catch (_e) {
				// ignore
			}
			this.port = undefined
		}
	}
}
