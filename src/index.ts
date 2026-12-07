import type { SomeCompanionConfigField, CompanionVariableValues, ModuleLogger } from '@companion-module/base'
import { InstanceBase, InstanceStatus, Regex, createModuleLogger } from '@companion-module/base'
import type { WingTypes } from './types.js'
import type { WingConfig } from './config.js'
import { GetConfigFields, consolePort, loadedVariableGroups } from './config.js'
import { createActions } from './actions/index.js'
import { FeedbackId, createFeedbacks } from './feedbacks/index.js'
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
import { ConsoleSession, IDENTITY_ADDRESSES, type SessionStatus } from './handlers/console-session.js'
import { StateHandler } from './handlers/state-handler.js'
import { VariableHandler } from './handlers/variable-handler.js'
import { OscForwarder } from './handlers/osc-forwarder.js'
import { UpgradeScripts } from './upgrades.js'

export { UpgradeScripts }

export default class WingInstance extends InstanceBase<WingTypes> {
	config!: WingConfig
	model: ModelSpec

	deviceDetector: WingDeviceDetectorInterface | undefined
	session: ConsoleSession | undefined
	stateHandler: StateHandler | undefined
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
		this.setupSession()
		this.setupStateHandler()
		this.setupVariableHandler()
		this.transitions.setUpdateRate(config.fadeUpdateRate ?? 50)
		this.setupOscForwarder()
		this.updateActions()
		this.updateFeedbacks()
	}

	private stop(): void {
		this.session?.close()
		this.stateHandler?.destroy()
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

	private setupSession(): void {
		const session = new ConsoleSession({
			model: this.model,
			config: this.config,
			logger: this.logger,
			hooks: {
				status: (status) => this.showStatus(status),
				messages: (batch) => {
					for (const msg of batch) {
						const identity = (msg.args as { value?: unknown }[] | undefined)?.[0]?.value
						if (IDENTITY_ADDRESSES.has(msg.address) && typeof identity === 'string') {
							this.connectionStatus.reportIdentity(identity)
						}
						this.oscForwarder?.send(msg)
					}
					this.stateHandler?.processMessage(batch)
					this.variableHandler?.processMessage(batch)
				},
				checkFeedbacks: (ids) => {
					if (ids.length > 0) this.checkFeedbacks(...(ids as [FeedbackId, ...FeedbackId[]]))
				},
				request: (path) => this.stateHandler?.ensureLoaded(path),
				refetch: () => {
					this.subscribeActions()
					this.stateHandler?.requestUpdate()
				},
			},
		})
		this.session = session
		this.connectionStatus.reset(this.model.id)

		const ipPattern = Regex.IP.replace(/^\/|\/$/g, '')
		const ipRegex = new RegExp(ipPattern)

		if (!ipRegex.test(this.config.host ?? '')) {
			this.updateStatus(InstanceStatus.BadConfig, 'No host configured')
			return
		}

		session.open(this.config.host!, consolePort(this.config))
	}

	private showStatus(status: SessionStatus): void {
		const host = this.config.host
		this.connectionStatus.setAnswering(status.state === 'ok')
		switch (status.state) {
			case 'connecting':
				this.updateStatus(InstanceStatus.Connecting, 'Waiting for answer from console...')
				break
			case 'ok':
				this.updateStatus(InstanceStatus.Ok)
				this.logger?.info(`Console at ${host} is answering`)
				break
			case 'no-answer':
				this.updateStatus(InstanceStatus.Disconnected, `No answer from console at ${host}`)
				this.logger?.warn(`No answer from console at ${host}`)
				break
			case 'failed':
				this.updateStatus(InstanceStatus.ConnectionFailure, status.message)
				break
			case 'closed':
				this.updateStatus(InstanceStatus.Disconnected, 'OSC connection closed')
				this.stateHandler?.clearState()
				break
		}
	}

	private setupStateHandler(): void {
		this.stateHandler = new StateHandler(this.model, this.logger)
		this.stateHandler.setTimeout(this.config.requestTimeout ?? 200)

		this.stateHandler.on('request', (path: string, arg?: string | number) => {
			this.session?.send(path, arg).catch(() => {})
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

	private setupVariableHandler(): void {
		this.variableHandler = new VariableHandler(this.model, this.config.variableUpdateRate, this.logger)

		this.variableHandler.on('create-variables', (variables) => {
			this.setVariableDefinitions(variables)
		})

		this.variableHandler.on('update-variables', (updates: CompanionVariableValues) => {
			this.setVariableValues(updates)
		})

		this.variableHandler.on('send', (cmd: string, arg?: number | string) => {
			this.session?.send(cmd, arg).catch(() => {})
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
