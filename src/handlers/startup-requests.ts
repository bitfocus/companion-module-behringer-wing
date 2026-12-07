import { createModuleLogger } from '@companion-module/base'
import type { ModelSpec } from '../models/types.js'
import type { ConsoleWire } from './console-session.js'
import { loadedVariableGroups, variableRequestChunkSize, variableRequestChunkWait, type WingConfig } from '../config.js'
import { getAllVariables, variablePaths } from '../variables/index.js'
import { Library } from '../commands/control.js'

const logger = createModuleLogger('Connection')

export type PrefetchConfig = Pick<
	WingConfig,
	'skippedVariableGroups' | 'startupVariableRequestChunkSize' | 'startupVariableRequestChunkWait'
>

export class StartupRequests {
	private readonly prefetchTimers = new Set<NodeJS.Timeout>()

	constructor(private readonly wire: ConsoleWire) {}

	requestNames(model: ModelSpec): void {
		logger.info('Requesting all names...')

		const names = getAllVariables(model, []).filter(({ variableId }) => variableId.endsWith('_name'))
		for (const path of variablePaths(names)) this.wire.get(path)
	}

	/** Cancels a prefetch still running first. */
	prefetchVariables(model: ModelSpec, config: PrefetchConfig): void {
		this.cancel()
		const paths = variablePaths(getAllVariables(model, loadedVariableGroups(config)))

		const chunkSize = config.startupVariableRequestChunkSize ?? variableRequestChunkSize.default
		const chunkWait = config.startupVariableRequestChunkWait ?? variableRequestChunkWait.default
		const chunks = Math.ceil(paths.length / chunkSize)
		for (let c = 0; c < chunks; c++) {
			const pathChunk = paths.slice(c * chunkSize, (c + 1) * chunkSize)
			const timer = setTimeout(() => {
				this.prefetchTimers.delete(timer)
				for (const path of pathChunk) this.wire.get(path, { quiet: true })
			}, c * chunkWait)
			this.prefetchTimers.add(timer)
		}

		// Lists the library content, including the scene list
		this.wire.get(Library.node, { node: '?' })
	}

	cancel(): void {
		this.prefetchTimers.forEach((timer) => clearTimeout(timer))
		this.prefetchTimers.clear()
	}
}
