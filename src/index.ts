import type { SomeCompanionConfigField, CompanionVariableValues, ModuleLogger } from '@companion-module/base'
import { InstanceBase, InstanceStatus, Regex, createModuleLogger } from '@companion-module/base'
import type { WingTypes } from './types.js'
import type { WingConfig } from './config.js'
import { GetConfigFields, consolePort, loadedVariableGroups } from './config.js'
import { createActions } from './actions/index.js'
import { FeedbackId, createFeedbacks } from './feedbacks/index.js'
import type { OscMessage } from 'osc'
import { WingTransitions } from './handlers/transitions.js'
import { createDeskContext, type DeskContext } from './desk-context.js'
import { TapTempo } from './handlers/tap-tempo.js'
import { ConnectionStatus } from './handlers/connection-status.js'
import type { WingDeviceDetectorInterface } from './handlers/device-detector.js'
import { WingDeviceDetectorInstance } from './handlers/device-detector.js'
import type { ModelSpec } from './models/types.js'
import { WingModel } from './models/types.js'
import { getDeskModel } from './models/index.js'
import { createPresets } from './presets/index.js'
import { ConnectionHandler, IDENTITY_ADDRESSES } from './handlers/connection-handler.js'
import { StartupRequests } from './handlers/startup-requests.js'
import { StateHandler } from './handlers/state-handler.js'
import { FeedbackHandler } from './handlers/feedback-handler.js'
import { VariableHandler } from './handlers/variable-handler.js'
import { OscForwarder } from './handlers/osc-forwarder.js'
import debounceFn, { type DebouncedFunction } from 'debounce-fn'
import { UpgradeScripts } from './upgrades.js'

export { UpgradeScripts }

export default class WingInstance extends InstanceBase<WingTypes> {
	private readonly debounceHandleMessages: DebouncedFunction<[], void>
	private readonly messages = new Set<OscMessage>()

	config!: WingConfig
	model: ModelSpec

	deviceDetector: WingDeviceDetectorInterface | undefined
	connection: ConnectionHandler | undefined
	private startupRequests: StartupRequests | undefined
	stateHandler: StateHandler | undefined
	feedbackHandler: FeedbackHandler | undefined
	variableHandler: VariableHandler | undefined
	transitions: WingTransitions
	tapTempo: TapTempo
	connectionStatus: ConnectionStatus
	oscForwarder: OscForwarder | undefined
	logger: ModuleLogger | undefined
	readonly desk: DeskContext = createDeskContext(this)
	private readonly onNoDeviceDetected = (): void => {
		this.logger?.warn(
			'The device detector was not able to detect a console on the network. This behavior is normal when multiple network interfaces are active. The module is still functional.',
		)
	}

	constructor(internal: unknown) {
		super(internal)
		this.model = getDeskModel(WingModel.Full) // later populated correctly
		this.transitions = new WingTransitions(this.desk, () => this.checkFeedbacks(FeedbackId.FadeRunning))
		this.tapTempo = new TapTempo((ids) => this.checkFeedbacksById(...ids))
		this.connectionStatus = new ConnectionStatus(() => this.checkFeedbacks(FeedbackId.ConnectionState))
		this.debounceHandleMessages = debounceFn(
			() => {
				this.handleMessages()
				this.messages.clear()
			},
			{
				wait: 20,
				maxWait: 100,
				before: false,
				after: true,
			},
		)
	}

	async init(config: WingConfig): Promise<void> {
		this.logger = createModuleLogger('Behringer-Wing')
		await this.configUpdated(config)
	}

	async destroy(): Promise<void> {
		this.releaseDeviceDetector()
		this.transitions.stopAll()
		this.tapTempo.stopAll()
		this.stop()
	}

	private start(config: WingConfig): void {
		this.setupDeviceDetector()
		this.setupConnectionHandler()
		this.setupStateHandler()
		this.setupFeedbackHandler()
		this.setupVariableHandler()
		this.transitions.setUpdateRate(config.fadeUpdateRate ?? 50)
		this.setupOscForwarder()
		this.updateActions()
		this.updateFeedbacks()
	}

	private stop(): void {
		this.debounceHandleMessages.cancel()
		this.messages.clear()
		// Node delivers the old socket's close after the new connection is set up
		for (const handler of [this.connection, this.stateHandler, this.feedbackHandler, this.variableHandler]) {
			handler?.removeAllListeners()
		}
		this.startupRequests?.cancel()
		this.connection?.close()
		this.stateHandler?.destroy()
		this.feedbackHandler?.destroy()
		this.oscForwarder?.close()
		this.oscForwarder = undefined
		this.variableHandler?.destroy()
	}

	async configUpdated(config: WingConfig): Promise<void> {
		this.config = config
		this.model = getDeskModel(this.config.model)

		this.stop()
		this.start(config)
	}

	getConfigFields(): SomeCompanionConfigField[] {
		return GetConfigFields(this.config)
	}

	updateActions(): void {
		this.setActionDefinitions(
			createActions(this.desk, {
				tapTempo: this.tapTempo,
				onStoredChange: () => this.checkFeedbacks(FeedbackId.ChangedSinceStored),
			}),
		)
	}

	updateFeedbacks(): void {
		this.setFeedbackDefinitions(
			createFeedbacks(this.desk, { tapTempo: this.tapTempo, connectionStatus: this.connectionStatus }),
		)
	}

	private setupDeviceDetector(): void {
		this.deviceDetector = WingDeviceDetectorInstance
		if (this.logger !== undefined) {
			this.deviceDetector.addLogger(this.logger)
		}
		this.deviceDetector.subscribe(this.id)
		this.deviceDetector.off('no-device-detected', this.onNoDeviceDetected)
		this.deviceDetector.on('no-device-detected', this.onNoDeviceDetected)
	}

	private releaseDeviceDetector(): void {
		if (!this.deviceDetector) return
		this.deviceDetector.off('no-device-detected', this.onNoDeviceDetected)
		this.deviceDetector.removeLogger()
		this.deviceDetector.unsubscribe(this.id)
		this.deviceDetector = undefined
	}

	private setupConnectionHandler(): void {
		const connection = new ConnectionHandler(this.logger)
		this.connection = connection
		this.startupRequests = new StartupRequests(async (...args) => connection.sendCommand(...args), this.logger)
		this.connectionStatus.reset(this.model.id)

		const ipPattern = Regex.IP.replace(/^\/|\/$/g, '')
		const ipRegex = new RegExp(ipPattern)

		if (!ipRegex.test(this.config.host ?? '')) {
			this.updateStatus(InstanceStatus.BadConfig, 'No host configured')
			return
		}

		this.connection.open('0.0.0.0', 0, this.config.host!, consolePort(this.config))
		this.connection.setSubscriptionInterval(this.config.subscriptionInterval ?? 9000)

		this.connection?.on('ready', () => {
			this.connection?.startSubscription()
			this.updateStatus(InstanceStatus.Connecting, 'Waiting for answer from console...')
			this.runStartupSteps()
		})

		this.connection?.on('alive', (recovered: boolean) => {
			this.updateStatus(InstanceStatus.Ok)
			this.connectionStatus.setAnswering(true)
			this.logger?.info(`Console at ${this.config.host} is answering`)
			if (recovered) {
				this.connection?.resubscribe()
				this.runStartupSteps()
			}
		})

		this.connection?.on('timeout', () => {
			this.updateStatus(InstanceStatus.Disconnected, `No answer from console at ${this.config.host}`)
			this.connectionStatus.setAnswering(false)
			this.logger?.warn(`No answer from console at ${this.config.host}`)
		})

		this.connection?.on('error', (err: Error) => {
			this.updateStatus(InstanceStatus.ConnectionFailure, err.message)
			this.connectionStatus.setAnswering(false)
		})

		this.connection?.on('close', () => {
			this.updateStatus(InstanceStatus.Disconnected, 'OSC connection closed')
			this.connectionStatus.setAnswering(false)
			this.startupRequests?.cancel()
			this.stateHandler?.clearState()
		})

		this.connection?.on('message', (msg: OscMessage) => {
			const identity = (msg.args as { value?: unknown }[] | undefined)?.[0]?.value
			if (IDENTITY_ADDRESSES.has(msg.address) && typeof identity === 'string') {
				this.connectionStatus.reportIdentity(identity)
			}
			this.messages.add(msg)
			this.oscForwarder?.send(msg)
			this.debounceHandleMessages()
		})
	}

	private runStartupSteps(): void {
		this.feedbackHandler?.startPolling()
		this.startupRequests?.requestNames(this.model)
		if (this.config.prefetchVariablesOnStartup) {
			this.startupRequests?.prefetchVariables(this.model, this.config)
		}
		this.stateHandler?.requestUpdate()
	}

	private handleMessages(): void {
		this.stateHandler?.processMessage(this.messages)
		this.feedbackHandler?.processMessage(this.messages)
		this.variableHandler?.processMessage(this.messages)
	}

	private setupStateHandler(): void {
		this.stateHandler = new StateHandler(this.model, this.logger)
		this.stateHandler.setTimeout(this.config.requestTimeout ?? 200)

		this.stateHandler.on('request', (path: string, arg?: string | number) => {
			this.connection?.sendCommand(path, arg).catch(() => {})
		})

		this.stateHandler.on('request-failed', (path: string) => {
			if (this.config.panicOnLostRequest) {
				this.updateStatus(InstanceStatus.ConnectionFailure, `Request failed for ${path}`)
			}
		})

		this.stateHandler.on('update', () => {
			this.updateActions()
			this.updateFeedbacks()
			const [presetSections, presetDefinitions] = createPresets(this.desk)
			this.setPresetDefinitions(presetSections, presetDefinitions)
			this.checkAllFeedbacks()
		})
	}

	private setupFeedbackHandler(): void {
		this.feedbackHandler = new FeedbackHandler(this.logger)

		this.feedbackHandler.on('check-feedbacks', (feedbacks: FeedbackId[]) => {
			if (feedbacks.length > 0) this.checkFeedbacks(...(feedbacks as [FeedbackId, ...FeedbackId[]]))
		})

		this.feedbackHandler.on('poll-request', (paths: string[]) => {
			paths.forEach((path) => {
				this.logger?.debug(path)
				this.stateHandler?.ensureLoaded(path)
			})
		})
	}

	private setupVariableHandler(): void {
		this.variableHandler = new VariableHandler(this.model, this.config.variableUpdateRate, this.logger)

		this.variableHandler.on('create-variables', (variables) => {
			this.setVariableDefinitions(variables)
		})

		this.variableHandler.on('update-variables', (updates: CompanionVariableValues) => {
			this.setVariableValues(updates)
		})

		this.variableHandler.on('send', (cmd: string, arg?: number | string) => {
			this.connection?.sendCommand(cmd, arg).catch(() => {})
		})

		this.variableHandler?.setupVariables(loadedVariableGroups(this.config))
	}

	private setupOscForwarder(): void {
		if (!this.oscForwarder) {
			this.oscForwarder = new OscForwarder(this.logger)
		}
		this.oscForwarder?.setup(
			this.config.enableOscForwarding,
			this.config.oscForwardingHost,
			this.config.oscForwardingPort,
		)
	}
}
