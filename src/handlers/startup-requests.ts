import { createModuleLogger } from '@companion-module/base'
import type { ModelSpec } from '../models/types.js'
import type { ConsoleSession } from './console-session.js'
import { loadedVariableGroups, type WingConfig } from '../config.js'
import { getAllVariables, variablePaths } from '../variables/index.js'
import { Library } from '../commands/control.js'

const logger = createModuleLogger('Connection')

type SendCommand = ConsoleSession['send']

export type PrefetchConfig = Pick<
	WingConfig,
	'skippedVariableGroups' | 'startupVariableRequestChunkSize' | 'startupVariableRequestChunkWait'
>

export class StartupRequests {
	private readonly send: SendCommand
	private readonly prefetchTimers = new Set<NodeJS.Timeout>()

	constructor(send: SendCommand) {
		// Sends fail once the connection is closed, which ends the startup requests anyway
		this.send = async (...args) => send(...args).catch(() => {})
	}

	requestNames(model: ModelSpec): void {
		logger.info('Requesting all names...')

		const names = getAllVariables(model, []).filter(({ variableId }) => variableId.endsWith('_name'))
		for (const path of variablePaths(names)) void this.send(path)
	}

	/** Cancels a prefetch still running first. */
	prefetchVariables(model: ModelSpec, config: PrefetchConfig): void {
		this.cancel()
		const paths = variablePaths(getAllVariables(model, loadedVariableGroups(config)))

		const chunkSize = config.startupVariableRequestChunkSize ?? 500
		const chunkWait = config.startupVariableRequestChunkWait ?? 100
		const chunks = Math.ceil(paths.length / chunkSize)
		for (let c = 0; c < chunks; c++) {
			const pathChunk = paths.slice(c * chunkSize, (c + 1) * chunkSize)
			const timer = setTimeout(() => {
				this.prefetchTimers.delete(timer)
				for (const path of pathChunk) void this.send(path, undefined, undefined, true)
			}, c * chunkWait)
			this.prefetchTimers.add(timer)
		}

		// Lists the library content, including the scene list
		void this.send(Library.node, '?')
	}

	cancel(): void {
		this.prefetchTimers.forEach((timer) => clearTimeout(timer))
		this.prefetchTimers.clear()
	}
}
