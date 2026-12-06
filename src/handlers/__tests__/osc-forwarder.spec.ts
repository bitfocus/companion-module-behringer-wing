import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { OscForwarder } from '../osc-forwarder.js'
import { FakeUDPPort, createLogger, oscMsg, type FakeLogger } from './helpers.js'

vi.mock('osc', async () => (await import('./helpers.js')).oscModuleMock)

describe('OscForwarder', () => {
	let forwarder: OscForwarder
	let logger: FakeLogger

	beforeEach(() => {
		logger = createLogger()
		forwarder = new OscForwarder(logger)
	})

	afterEach(() => {
		forwarder.close()
		FakeUDPPort.reset()
	})

	it('opens no port while disabled or incompletely configured', () => {
		forwarder.setup(false, '10.0.0.5', 9000, logger)
		forwarder.setup(true, '', 9000, logger)
		forwarder.setup(true, '10.0.0.5', undefined, logger)
		expect(FakeUDPPort.instances).toEqual([])
	})

	it('forwards every message unchanged to the configured target', () => {
		forwarder.setup(true, '10.0.0.5', 9000, logger)
		const port = FakeUDPPort.last()
		expect(port.options).toMatchObject({ remoteAddress: '10.0.0.5', remotePort: 9000, localPort: 0, metadata: true })
		expect(port.open).toHaveBeenCalledOnce()

		forwarder.send(oscMsg('/ch/1/fdr', -6))
		expect(port.sent).toEqual([oscMsg('/ch/1/fdr', -6)])
	})

	it('does not forward the replies to the liveness probe', () => {
		forwarder.setup(true, '10.0.0.5', 9000, logger)
		forwarder.send(oscMsg('/*', 'WING,192.168.1.10,PGM,ngc-full,1,3.0.5'))
		forwarder.send(oscMsg('/?', 'WING,192.168.1.10,PGM,ngc-full,1,3.0.5'))
		expect(FakeUDPPort.last().sent).toEqual([])
	})

	it('closes the previous port when set up again', () => {
		forwarder.setup(true, '10.0.0.5', 9000, logger)
		const first = FakeUDPPort.last()
		forwarder.setup(true, '10.0.0.6', 9001, logger)

		expect(first.close).toHaveBeenCalledOnce()
		forwarder.send(oscMsg('/ch/1/mute', 1))
		expect(first.sent).toEqual([])
		expect(FakeUDPPort.last().sent).toHaveLength(1)
	})

	it('stops forwarding once disabled', () => {
		forwarder.setup(true, '10.0.0.5', 9000, logger)
		const port = FakeUDPPort.last()
		forwarder.setup(false, '10.0.0.5', 9000, logger)

		forwarder.send(oscMsg('/ch/1/mute', 1))
		expect(port.close).toHaveBeenCalledOnce()
		expect(port.sent).toEqual([])
	})

	it('logs instead of throwing when a send fails', () => {
		forwarder.setup(true, '10.0.0.5', 9000, logger)
		FakeUDPPort.last().send.mockImplementation(() => {
			throw new Error('EHOSTUNREACH')
		})

		expect(() => forwarder.send(oscMsg('/ch/1/mute', 1))).not.toThrow()
		expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining('EHOSTUNREACH'))
	})
})
