import type { MetaArgument } from 'osc'
import type { NodeMap } from './node-map.js'

export class ConsoleMirror {
	private readonly values = new Map<number, MetaArgument>()

	constructor(private map: NodeMap) {}

	/** @returns the node's path, or undefined for an id the Node Map does not know */
	apply(id: number, value: MetaArgument): string | undefined {
		this.values.set(id, value)
		return this.map.pathOf(id)
	}

	get(path: string): MetaArgument | undefined {
		const id = this.map.idOf(path)
		return id === undefined ? undefined : this.values.get(id)
	}

	valueOf(id: number): MetaArgument | undefined {
		return this.values.get(id)
	}

	forget(ids: readonly number[]): void {
		for (const id of ids) this.values.delete(id)
	}

	/** Drops the values of ids the new map does not know. */
	remap(map: NodeMap): void {
		this.map = map
		for (const id of this.values.keys()) if (map.pathOf(id) === undefined) this.values.delete(id)
	}

	get size(): number {
		return this.values.size
	}
}
