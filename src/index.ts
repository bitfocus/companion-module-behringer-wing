import type { SomeCompanionConfigField, CompanionVariableValues, ModuleLogger } from '@companion-module/base'
import { InstanceBase, InstanceStatus, Regex, createModuleLogger } from '@companion-module/base'
import type { InstanceBaseExt, WingTypes } from './types.js'
import type { WingConfig } from './config.js'
import {
	GetConfigFields,
	consolePort,
	loadedVariableGroups,
	meterKinds,
	meterPort,
	meterUpdateRateDefault,
} from './config.js'
import { createActions } from './actions/index.js'
import { GetFeedbacksList } from './feedbacks/index.js'
import type { OscMessage } from 'osc'
import { WingTransitions } from './handlers/transitions.js'
import { TapTempo } from './handlers/tap-tempo.js'
import type { WingDeviceDetectorInterface } from './handlers/device-detector.js'
import { WingDeviceDetectorInstance } from './handlers/device-detector.js'
import type { ModelSpec } from './models/types.js'
import { WingModel } from './models/types.js'
import { getDeskModel } from './models/index.js'
import { GetPresets } from './presets/index.js'
import { ConnectionHandler } from './handlers/connection-handler.js'
import { StateHandler } from './handlers/state-handler.js'
import { FeedbackHandler } from './handlers/feedback-handler.js'
import { VariableHandler } from './handlers/variable-handler.js'
import { OscForwarder } from './handlers/osc-forwarder.js'
import { MeterHandler } from './handlers/meter-handler.js'
import { buildMeterPlan } from './meters/plan.js'
import { meterFloorValues } from './meters/protocol.js'
import debounceFn, { type DebouncedFunction } from 'debounce-fn'
import { UpgradeScripts } from './upgrades.js'

export { UpgradeScripts }

export default class WingInstance extends InstanceBase<WingTypes> implements InstanceBaseExt<WingConfig> {
	private readonly debounceHandleMessages: DebouncedFunction<[], void>
	private readonly messages = new Set<OscMessage>()

	config!: WingConfig
	model: ModelSpec

	deviceDetector: WingDeviceDetectorInterface | undefined
	connection: ConnectionHandler | undefined
	stateHandler: StateHandler | undefined
	feedbackHandler: FeedbackHandler | undefined
	variableHandler: VariableHandler | undefined
	transitions: WingTransitions
	tapTempo: TapTempo
	oscForwarder: OscForwarder | undefined
	meterHandler: MeterHandler | undefined
	logger: ModuleLogger | undefined

	constructor(internal: unknown) {
		super(internal)
		this.model = getDeskModel(WingModel.Full) // later populated correctly
		this.transitions = new WingTransitions(this)
		this.tapTempo = new TapTempo((ids) => this.checkFeedbacksById(...ids))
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
		this.deviceDetector?.unsubscribe(this.id)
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
		this.setupMeterHandler()
		this.updateActions()
		this.updateFeedbacks()
	}

	private stop(): void {
		this.debounceHandleMessages.cancel()
		this.messages.clear()
		this.connection?.close()
		this.stateHandler?.clearState()
		this.oscForwarder?.close()
		this.oscForwarder = undefined
		this.variableHandler?.destroy()
		this.meterHandler?.destroy()
		this.meterHandler = undefined
	}

	async configUpdated(config: WingConfig): Promise<void> {
		const meterKindsBefore = this.config ? meterKinds(this.config).join() : ''
		this.config = config
		this.model = getDeskModel(this.config.model)

		this.stop()
		this.start(config)
		// Presets otherwise follow only console updates, so the Meters section would lag behind the config.
		if (meterKinds(config).join() !== meterKindsBefore) this.updatePresets()
	}

	getConfigFields(): SomeCompanionConfigField[] {
		return GetConfigFields(this)
	}

	updateActions(): void {
		this.setActionDefinitions(createActions(this))
	}

	updateFeedbacks(): void {
		this.setFeedbackDefinitions(GetFeedbacksList(this))
	}

	updatePresets(): void {
		const [presetSections, presetDefinitions] = GetPresets(this)
		this.setPresetDefinitions(presetSections, presetDefinitions)
	}

	private setupDeviceDetector(): void {
		this.deviceDetector = WingDeviceDetectorInstance
		if (this.logger !== undefined) {
			this.deviceDetector.addLogger(this.logger)
		}
		this.deviceDetector.subscribe(this.id)
		if (this.deviceDetector) {
			;(this.deviceDetector as any).on?.('no-device-detected', () => {
				this.logger?.warn(
					'The device detector was not able to detect a console on the network. This behavior is normal when multiple network interfaces are active. The module is still functional.',
				)
			})
		}
	}

	private setupConnectionHandler(): void {
		this.connection = new ConnectionHandler(this.logger)

		if (!isValidHost(this.config.host)) {
			this.updateStatus(InstanceStatus.BadConfig, 'No host configured')
		}

		this.connection.open('0.0.0.0', 0, this.config.host!, consolePort(this.config))
		this.connection.setSubscriptionInterval(this.config.subscriptionInterval ?? 9000)
		this.connection.startSubscription()

		this.connection?.on('ready', () => {
			this.updateStatus(InstanceStatus.Connecting, 'Waiting for answer from console...')
			this.runStartupSteps()
		})

		this.connection?.on('alive', (recovered: boolean) => {
			this.updateStatus(InstanceStatus.Ok)
			this.logger?.info(`Console at ${this.config.host} is answering`)
			if (recovered) {
				this.meterHandler?.retryNow()
				this.connection?.resubscribe()
				this.runStartupSteps()
			}
		})

		this.connection?.on('timeout', () => {
			this.updateStatus(InstanceStatus.Disconnected, `No answer from console at ${this.config.host}`)
			this.logger?.warn(`No answer from console at ${this.config.host}`)
		})

		this.connection?.on('error', (err: Error) => {
			this.logger?.error(JSON.stringify(err))
			this.updateStatus(InstanceStatus.ConnectionFailure, err.message)
		})

		this.connection?.on('close', () => {
			this.updateStatus(InstanceStatus.Disconnected, 'OSC connection closed')
			this.stateHandler?.clearState()
		})

		this.connection?.on('message', (msg: OscMessage) => {
			this.messages.add(msg)
			this.oscForwarder?.send(msg)
			this.debounceHandleMessages()
		})
	}

	/**
	 * Request the data the module needs from the console.
	 */
	private runStartupSteps(): void {
		this.feedbackHandler?.startPolling()
		this.stateHandler?.state?.requestNames(this)
		if (this.config.prefetchVariablesOnStartup) {
			void this.stateHandler?.state?.requestAllVariables(this)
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
			this.updatePresets()
			this.setActionDefinitions(createActions(this))
			this.setFeedbackDefinitions(GetFeedbacksList(this))
			this.checkAllFeedbacks()
		})
	}

	private setupFeedbackHandler(): void {
		this.feedbackHandler = new FeedbackHandler(this.logger)

		this.feedbackHandler.on('check-feedbacks', (feedbacks: string[]) => {
			if (feedbacks.length > 0) this.checkFeedbacks(...(feedbacks as [string, ...string[]]))
		})

		this.feedbackHandler.on('poll-request', (paths: string[]) => {
			paths.forEach((path) => {
				this.logger?.info(path)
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

	/** Opens the Meter Stream when a meter group is enabled. It runs apart from OSC, which works without it. */
	private setupMeterHandler(): void {
		const kinds = meterKinds(this.config)
		if (kinds.length === 0) return
		const plan = buildMeterPlan(kinds, this.model)
		if (!isValidHost(this.config.host)) {
			// Levels from an earlier config would otherwise stay frozen on the gauges.
			this.setVariableValues(meterFloorValues(plan))
			return
		}
		this.meterHandler = new MeterHandler({
			host: this.config.host,
			port: meterPort(this.config),
			plan,
			updateRate: this.config.meterUpdateRate ?? meterUpdateRateDefault,
			logger: this.logger,
		})
		this.meterHandler.on('update-variables', (updates: CompanionVariableValues) => {
			this.setVariableValues(updates)
		})
		this.meterHandler.start()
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

const ipRegex = new RegExp(Regex.IP.replace(/^\/|\/$/g, ''))

function isValidHost(host: string | undefined): host is string {
	return ipRegex.test(host ?? '')
}
