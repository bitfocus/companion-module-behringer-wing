import type { SomeCompanionConfigField, CompanionVariableValues } from '@companion-module/base'
import { InstanceBase, InstanceStatus, Regex, createModuleLogger } from '@companion-module/base'
import type { WingTypes } from './types.js'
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
import { createFeedbacks } from './feedbacks/index.js'
import { WingTransitions } from './handlers/transitions.js'
import { createConsoleWire, createDeskContext, type DeskContext } from './desk-context.js'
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
import { MeterHandler } from './handlers/meter-handler.js'
import { NativePort } from './native/native-port.js'
import { buildMeterPlan } from './meters/plan.js'
import { meterFloorValues } from './meters/protocol.js'
import { MeterWatchers } from './meters/watchers.js'
import { ClipHolds } from './meters/clip-holds.js'
import { UpgradeScripts } from './upgrades.js'

export { UpgradeScripts }

const logger = createModuleLogger('Connection')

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
	meterHandler: MeterHandler | undefined
	readonly meterWatchers = new MeterWatchers({
		request: (strips) => this.meterHandler?.request('feedbacks', strips),
		recheck: (...ids) => this.checkFeedbacksById(...ids),
		level: (id) => this.meterHandler?.level(id),
	})
	readonly clipHolds = new ClipHolds((id) => this.checkFeedbacksById(id))
	readonly desk: DeskContext = createDeskContext(this)
	private readonly wire = createConsoleWire(this)
	private readonly onNoDeviceDetected = (): void => {
		logger.warn(
			'The device detector was not able to detect a console on the network. This behavior is normal when multiple network interfaces are active. The module is still functional.',
		)
	}

	constructor(internal: unknown) {
		super(internal)
		this.model = getDeskModel(WingModel.Full) // later populated correctly
		this.transitions = new WingTransitions(this.desk)
		this.tapTempo = new TapTempo(this.desk)
		this.connectionStatus = new ConnectionStatus(this.desk)
	}

	async init(config: WingConfig): Promise<void> {
		await this.configUpdated(config)
	}

	async destroy(): Promise<void> {
		this.releaseDeviceDetector()
		this.transitions.stopAll()
		this.tapTempo.stopAll()
		this.clipHolds.destroy()
		this.stop()
	}

	private start(config: WingConfig): void {
		this.setupDeviceDetector()
		this.setupSession()
		this.setupStateHandler()
		this.setupVariableHandler()
		this.transitions.setUpdateRate(config.fadeUpdateRate ?? 50)
		this.setupOscForwarder()
		this.setupMeterHandler()
		this.updateActions()
		this.updateFeedbacks()
	}

	private stop(): void {
		this.session?.close()
		this.stateHandler?.destroy()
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
		return GetConfigFields(this.config)
	}

	updateActions(): void {
		this.setActionDefinitions(createActions(this.desk))
	}

	updateFeedbacks(): void {
		this.setFeedbackDefinitions(createFeedbacks(this.desk))
	}

	updatePresets(): void {
		const [presetSections, presetDefinitions] = createPresets(this.desk, meterKinds(this.config))
		this.setPresetDefinitions(presetSections, presetDefinitions)
	}

	private setupDeviceDetector(): void {
		this.deviceDetector = WingDeviceDetectorInstance
		this.deviceDetector.subscribe(this.id)
		this.deviceDetector.off('no-device-detected', this.onNoDeviceDetected)
		this.deviceDetector.on('no-device-detected', this.onNoDeviceDetected)
	}

	private releaseDeviceDetector(): void {
		if (!this.deviceDetector) return
		this.deviceDetector.off('no-device-detected', this.onNoDeviceDetected)
		this.deviceDetector.unsubscribe(this.id)
		this.deviceDetector = undefined
	}

	private setupSession(): void {
		const session = new ConsoleSession({
			model: this.model,
			config: this.config,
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
				removed: (paths) => {
					this.stateHandler?.forget(paths)
					this.variableHandler?.clear(paths)
				},
				refetch: () => {
					// An answering console is the earliest sign that a lost Meter Stream can connect again
					this.meterHandler?.retryNow()
					this.subscribeActions()
					this.stateHandler?.requestUpdate()
					const state = this.stateHandler?.state
					const port = this.session?.port
					if (state?.mirrored && port instanceof NativePort) {
						this.variableHandler?.loadAll((path) => state.get(path)?.[0], port.remoteAddress ?? this.config.host ?? '')
					}
				},
			},
			osc: this.desk.osc,
			recheck: this.desk.recheck,
		})
		this.session = session
		this.connectionStatus.reset(this.model.id)

		if (!isValidHost(this.config.host)) {
			this.updateStatus(InstanceStatus.BadConfig, 'No host configured')
			return
		}

		session.open(
			this.config.host,
			this.config.protocol === 'native' ? meterPort(this.config) : consolePort(this.config),
		)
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
				logger.info(`Console at ${host} is answering`)
				break
			case 'no-answer':
				this.updateStatus(InstanceStatus.Disconnected, `No answer from console at ${host}`)
				logger.warn(`No answer from console at ${host}`)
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
		const port = this.session?.port
		this.stateHandler = new StateHandler(
			this.model,
			this.wire,
			port instanceof NativePort ? (path) => port.oscValue(path) : undefined,
		)
		this.stateHandler.setTimeout(this.config.requestTimeout ?? 200)

		this.stateHandler.on('request-failed', (path: string) => {
			if (this.config.panicOnLostRequest) {
				this.updateStatus(InstanceStatus.ConnectionFailure, `Request failed for ${path}`)
			}
		})

		this.stateHandler.on('update', () => {
			this.updateActions()
			this.updateFeedbacks()
			this.updatePresets()
			this.checkAllFeedbacks()
		})
	}

	private setupVariableHandler(): void {
		this.variableHandler = new VariableHandler(this.model, this.wire, this.config.variableUpdateRate)

		this.variableHandler.on('create-variables', (variables) => {
			this.setVariableDefinitions(variables)
		})

		this.variableHandler.on('update-variables', (updates: CompanionVariableValues) => {
			this.setVariableValues(updates)
		})

		this.variableHandler?.setupVariables(loadedVariableGroups(this.config))
	}

	/** The Meter Stream runs apart from OSC, which works without it, and connects only while meters are requested. */
	private setupMeterHandler(): void {
		const plan = buildMeterPlan(meterKinds(this.config), this.model)
		this.meterWatchers.recheckAll()
		if (!isValidHost(this.config.host)) {
			// Levels from an earlier config would otherwise stay frozen on the gauges.
			this.setVariableValues(meterFloorValues(plan))
			return
		}
		const port = this.session?.port
		this.meterHandler = new MeterHandler({
			host: this.config.host,
			updateRate: this.config.meterUpdateRate ?? meterUpdateRateDefault,
			...(port instanceof NativePort ? { link: port } : { port: meterPort(this.config) }),
		})
		const variableIds = new Set(plan.variableIds)
		this.meterHandler.on('levels', (levels: CompanionVariableValues) => {
			const variables = Object.entries(levels).filter(([id]) => variableIds.has(id))
			if (variables.length > 0) this.setVariableValues(Object.fromEntries(variables))
			this.meterWatchers.levelsChanged(Object.keys(levels))
		})
		this.meterHandler.request('variables', plan.strips)
		this.meterHandler.request('feedbacks', this.meterWatchers.strips())
	}

	private setupOscForwarder(): void {
		if (!this.oscForwarder) {
			this.oscForwarder = new OscForwarder()
		}
		this.oscForwarder?.setup(
			this.config.enableOscForwarding && this.config.protocol !== 'native',
			this.config.oscForwardingHost,
			this.config.oscForwardingPort,
		)
	}
}

const ipRegex = new RegExp(Regex.IP.replace(/^\/|\/$/g, ''))

function isValidHost(host: string | undefined): host is string {
	return ipRegex.test(host ?? '')
}
