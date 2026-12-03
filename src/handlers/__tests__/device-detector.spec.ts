import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { WingDeviceDetector } from '../device-detector.js'
import { WingModel } from '../../models/types.js'
import { FakeUDPPort, createLogger, oscMsg } from './helpers.js'

vi.mock('osc', async () => (await import('./helpers.js')).oscModuleMock)

describe('WingDeviceDetector', () => {
	let detector: WingDeviceDetector
	let port: FakeUDPPort

	const announce = (ip: string, name: string) =>
		port.emit('message', oscMsg('/?', `WING,${ip},${name},ngc-full,S1234,3.1.0`))

	beforeEach(() => {
		vi.useFakeTimers({ now: new Date('2026-01-01T12:00:00Z') })
		detector = new WingDeviceDetector()
		detector.subscribe('instance-1')
		port = FakeUDPPort.last()
	})

	afterEach(() => {
		detector.unsubscribe('instance-1')
		detector.unsubscribe('instance-2')
		vi.clearAllTimers()
		vi.useRealTimers()
		FakeUDPPort.reset()
	})

	it('broadcasts a discovery query on ready and every 10 seconds', async () => {
		expect(port.options).toMatchObject({ remoteAddress: '255.255.255.255', remotePort: 2223, broadcast: true })
		port.emit('ready')
		expect(port.sent).toEqual([{ address: '/?', args: [] }])

		await vi.advanceTimersByTimeAsync(20000)
		expect(port.sent).toHaveLength(3)
	})

	it('parses discovery replies into known devices, sorted by name', () => {
		announce('192.168.1.30', 'Stage')
		announce('192.168.1.20', 'FOH')
		announce('192.168.1.30', 'Stage')

		expect(detector.listKnown()).toEqual([
			{ address: '192.168.1.20', deviceName: 'FOH', model: WingModel.Full, lastSeen: Date.now() },
			{ address: '192.168.1.30', deviceName: 'Stage', model: WingModel.Full, lastSeen: Date.now() },
		])
	})

	it('ignores replies without a string argument', () => {
		port.emit('message', { address: '/?', args: [] })
		port.emit('message', oscMsg('/?', 42))
		expect(detector.listKnown()).toEqual([])
	})

	it('forgets a device that has not answered for 20 seconds', async () => {
		announce('192.168.1.20', 'FOH')
		await vi.advanceTimersByTimeAsync(25000)
		announce('192.168.1.30', 'Stage')

		expect(detector.listKnown().map((d) => d.deviceName)).toEqual(['Stage'])
	})

	it('reports when no device answers within 30 seconds', async () => {
		const noDevice = vi.fn()
		detector.on('no-device-detected', noDevice)
		await vi.advanceTimersByTimeAsync(30000)
		expect(noDevice).toHaveBeenCalledOnce()
	})

	it('does not report a missing device once one has answered', async () => {
		const noDevice = vi.fn()
		detector.on('no-device-detected', noDevice)
		announce('192.168.1.20', 'FOH')
		await vi.advanceTimersByTimeAsync(30000)
		expect(noDevice).not.toHaveBeenCalled()
	})

	it('shares one port between subscribers and closes it after the last one leaves', async () => {
		detector.subscribe('instance-2')
		expect(FakeUDPPort.instances).toHaveLength(1)

		detector.unsubscribe('instance-1')
		expect(port.close).not.toHaveBeenCalled()

		port.emit('ready')
		detector.unsubscribe('instance-2')
		expect(port.close).toHaveBeenCalledOnce()
		port.sent.length = 0
		await vi.advanceTimersByTimeAsync(20000)
		expect(port.sent).toEqual([])
	})

	it('reports no missing device after the last subscriber left', async () => {
		const noDevice = vi.fn()
		detector.on('no-device-detected', noDevice)
		detector.unsubscribe('instance-1')
		await vi.advanceTimersByTimeAsync(30000)
		expect(noDevice).not.toHaveBeenCalled()
	})

	it('logs to a remaining logger once another instance removes its own', () => {
		const first = createLogger()
		const second = createLogger()
		detector.addLogger(first)
		detector.addLogger(second)
		detector.removeLogger(second)
		announce('192.168.1.20', 'FOH')
		expect(first.info).toHaveBeenCalledOnce()
		expect(second.info).not.toHaveBeenCalled()

		detector.removeLogger(first)
		announce('192.168.1.30', 'Stage')
		expect(first.info).toHaveBeenCalledOnce()
	})

	it('reopens the port after a socket error', () => {
		port.emit('error', new Error('EADDRINUSE'))
		expect(port.close).toHaveBeenCalledOnce()
		expect(FakeUDPPort.instances).toHaveLength(2)
		expect(FakeUDPPort.last().open).toHaveBeenCalledOnce()
	})
})
