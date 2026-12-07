import type { ModuleLogger } from '@companion-module/base'
import type { ModelSpec } from '../models/types.js'
import type { ConnectionHandler } from './connection-handler.js'
import { loadedVariableGroups, type WingConfig } from '../config.js'
import { stripPath } from '../paths/index.js'
import { getAllVariables, variablePaths } from '../variables/index.js'
import { Library } from '../commands/control.js'

type SendCommand = ConnectionHandler['sendCommand']

export type PrefetchConfig = Pick<
	WingConfig,
	'skippedVariableGroups' | 'startupVariableRequestChunkSize' | 'startupVariableRequestChunkWait'
>

export class StartupRequests {
	private readonly send: SendCommand
	private readonly prefetchTimers = new Set<NodeJS.Timeout>()

	constructor(
		send: SendCommand,
		private readonly logger?: ModuleLogger,
	) {
		// Sends fail once the connection is closed, which ends the startup requests anyway
		this.send = async (...args) => send(...args).catch(() => {})
	}

	requestNames(model: ModelSpec): void {
		this.logger?.info('Requesting all names...')

		for (let ch = 1; ch <= model.channels; ch++) {
			void this.send(stripPath({ kind: 'ch', index: ch }, 'shownName'))
		}
		for (let aux = 1; aux <= model.auxes; aux++) {
			void this.send(stripPath({ kind: 'aux', index: aux }, 'shownName'))
		}
		for (let bus = 1; bus <= model.busses; bus++) {
			void this.send(stripPath({ kind: 'bus', index: bus }, 'name'))
		}
		for (let mtx = 1; mtx <= model.matrices; mtx++) {
			void this.send(stripPath({ kind: 'mtx', index: mtx }, 'shownName'))
		}
		for (let main = 1; main <= model.mains; main++) {
			void this.send(stripPath({ kind: 'main', index: main }, 'shownName'))
		}
		for (let dca = 1; dca <= model.dcas; dca++) {
			void this.send(stripPath({ kind: 'dca', index: dca }, 'name'))
		}
		for (let mgrp = 1; mgrp <= model.mutegroups; mgrp++) {
			void this.send(stripPath({ kind: 'mgrp', index: mgrp }, 'name'))
		}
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
