import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ConnectionStatus } from '../connection-status.js'
import { WingModel } from '../../models/types.js'
import type { FeedbackId } from '../../feedbacks/utils.js'

const identity = (model: string) => `WING,192.168.1.10,WING-1,${model},S1234,3.1.0`

describe('ConnectionStatus', () => {
	let changed: ReturnType<typeof vi.fn<(...ids: FeedbackId[]) => void>>
	let status: ConnectionStatus

	beforeEach(() => {
		changed = vi.fn()
		status = new ConnectionStatus({ recheck: changed })
		status.reset(WingModel.Compact)
	})

	it('is connecting until the console answers', () => {
		expect(status.state).toBe('connecting')
	})

	it('is connected once the console answers', () => {
		status.setAnswering(true)
		expect(status.state).toBe('connected')
		expect(changed).toHaveBeenCalledTimes(1)
	})

	it('goes back to connecting on a timeout and to connected on reconnect', () => {
		status.setAnswering(true)
		status.setAnswering(false)
		expect(status.state).toBe('connecting')
		status.setAnswering(true)
		expect(status.state).toBe('connected')
		expect(changed).toHaveBeenCalledTimes(3)
	})

	it('only reports a change when the state changes', () => {
		status.setAnswering(true)
		status.setAnswering(true)
		status.reportIdentity(identity('wing-compact'))
		expect(changed).toHaveBeenCalledTimes(1)
	})

	it.each([
		['ngc-full', WingModel.Full],
		['wing', WingModel.Full],
		['wing-bk', WingModel.Full],
		['wing-rack', WingModel.Rack],
		['wing-compact', WingModel.Compact],
	])('is wrong model when the console reports %s and %s is not configured', (reported, actual) => {
		const configured = actual === WingModel.Compact ? WingModel.Rack : WingModel.Compact
		status.reset(configured)
		status.setAnswering(true)
		status.reportIdentity(identity(reported))
		expect(status.state).toBe('wrong-model')

		status.reset(actual)
		status.setAnswering(true)
		status.reportIdentity(identity(reported))
		expect(status.state).toBe('connected')
	})

	it('reports the wrong model only while the console answers', () => {
		status.setAnswering(true)
		status.reportIdentity(identity('ngc-full'))
		expect(status.state).toBe('wrong-model')
		status.setAnswering(false)
		expect(status.state).toBe('connecting')
	})

	it('forgets the reported model on reset', () => {
		status.setAnswering(true)
		status.reportIdentity(identity('ngc-full'))
		status.reset(WingModel.Compact)
		status.setAnswering(true)
		expect(status.state).toBe('connected')
	})

	it('ignores replies that are not a WING identity', () => {
		status.setAnswering(true)
		status.reportIdentity('X32,192.168.1.10,X32-1,X32,1.0')
		expect(status.state).toBe('connected')
	})
})
