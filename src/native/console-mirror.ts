import type { MetaArgument } from 'osc'
import type { NodeMap } from './node-map.js'

export class ConsoleMirror {
	private readonly values = new Map<number, MetaArgument>()

	constructor(private readonly map: NodeMap) {}

	/** @returns the node's path, or undefined for an id the Node Map does not know */
	apply(id: number, value: MetaArgument): string | undefined {
		this.values.set(id, value)
		return this.map.pathOf(id)
	}

	get(path: string): MetaArgument | undefined {
		const id = this.map.idOf(path)
		return id === undefined ? undefined : this.values.get(id)
	}

	get size(): number {
		return this.values.size
	}
}
