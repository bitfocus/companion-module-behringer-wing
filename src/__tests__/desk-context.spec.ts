import { afterEach, describe, expect, it, vi } from 'vitest'
import { createDeskContext } from '../desk-context.js'
import { ConsoleSession } from '../handlers/console-session.js'
import { StateHandler } from '../handlers/state-handler.js'
import { WingTransitions } from '../handlers/transitions.js'
import { TapTempo } from '../handlers/tap-tempo.js'
import { ConnectionStatus } from '../handlers/connection-status.js'
import { FeedbackId } from '../feedbacks/utils.js'
import { getDeskModel } from '../models/index.js'
import { FakeUDPPort } from '../handlers/__tests__/helpers.js'

vi.mock('osc', async () => (await import('../handlers/__tests__/helpers.js')).oscModuleMock)

const createSession = () =>
	new ConsoleSession({
		model: getDeskModel(),
		config: {},
		hooks: { status: () => {}, messages: () => {}, refetch: () => {}, removed: () => {} },
		osc: { read: async () => true },
		recheck: () => {},
	})

describe('desk context', () => {
	function createDesk() {
		const model = getDeskModel()
		const source = {
			model,
			stateHandler: new StateHandler(model, { get: () => {} }),
			session: createSession(),
			get transitions() {
				return transitions
			},
			get tapTempo() {
				return tapTempo
			},
			get connectionStatus() {
				return connectionStatus
			},
			meterWatchers: { watch: () => {}, level: () => undefined },
			clipHolds: { update: () => false, clear: () => {} },
			checkFeedbacks: vi.fn<(...ids: FeedbackId[]) => void>(),
			checkFeedbacksById: vi.fn<(...ids: string[]) => void>(),
		}
		const desk = createDeskContext(source)
		const transitions = new WingTransitions(desk)
		const tapTempo = new TapTempo(desk)
		const connectionStatus = new ConnectionStatus(desk)
		return { source, desk }
	}

	afterEach(() => {
		vi.useRealTimers()
		FakeUDPPort.reset()
	})

	it('reads the current state after the state is cleared', () => {
		const { source, desk } = createDesk()
		desk.state.set('/ch/1/fdr', [{ type: 'f', value: -5 }])
		source.stateHandler.clearState()

		expect(desk.state).toBe(source.stateHandler.state)
		expect(desk.state.get('/ch/1/fdr')).toBeUndefined()
	})

	it('reads the feedback paths of the current session', () => {
		const { source, desk } = createDesk()
		source.session = createSession()

		expect(desk.feedbackPaths).toBe(source.session.feedbackPaths)
	})

	it('passes a node listing on to the state handler', () => {
		const { source, desk } = createDesk()
		const list = vi.spyOn(source.stateHandler, 'list')

		desk.osc.list('/$ctl/lib')

		expect(list).toHaveBeenCalledWith('/$ctl/lib')
	})

	it('reads through the state handler of the moment', async () => {
		const { source, desk } = createDesk()
		source.stateHandler = new StateHandler(getDeskModel(), { get: () => {} })
		const read = vi.spyOn(source.stateHandler, 'read').mockResolvedValue(true)

		expect(await desk.osc.read('/ch/1/fdr')).toBe(true)
		expect(read).toHaveBeenCalledWith('/ch/1/fdr')
	})

	it('rechecks the given feedbacks, and none when given no ids', () => {
		const { source, desk } = createDesk()

		desk.recheck()
		desk.recheckById()
		desk.recheck(FeedbackId.Mute, FeedbackId.FadeRunning)
		desk.recheckById('fb-a')

		expect(source.checkFeedbacks.mock.calls).toEqual([[FeedbackId.Mute, FeedbackId.FadeRunning]])
		expect(source.checkFeedbacksById.mock.calls).toEqual([['fb-a']])
	})

	it('sends fades over the connection as floats once it is open', async () => {
		vi.useFakeTimers()
		const { source, desk } = createDesk()
		source.session.open('192.168.1.20', 2223)

		desk.transitions.run('/ch/1/fdr', -30, -5, 0)
		await vi.advanceTimersByTimeAsync(0)

		expect(FakeUDPPort.last().sent).toContainEqual({ address: '/ch/1/fdr', args: { type: 'f', value: -5 } })
	})

	it('sends no fade before the connection is open', async () => {
		vi.useFakeTimers()
		const { desk } = createDesk()

		desk.transitions.run('/ch/1/fdr', -30, 0, 0)
		desk.transitions.run('/ch/2/fdr', -30, 0, 500)
		await vi.advanceTimersByTimeAsync(1000)

		expect(FakeUDPPort.instances.flatMap((port) => port.sent)).toEqual([])
	})
})
