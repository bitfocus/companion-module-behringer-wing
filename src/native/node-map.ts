import { ROOT_ID, type NodeDefinition } from './protocol.js'

const MAX_IN_FLIGHT = 64

export class NodeMap {
	private readonly byPath = new Map<string, NodeDefinition>()
	private readonly pathById = new Map<number, string>([[ROOT_ID, '']])
	private readonly byId = new Map<number, NodeDefinition>()
	private readonly children = new Map<number, number[]>()
	private leafCount = 0

	/** Ignores a definition whose parent is not in the map yet. */
	add(definition: NodeDefinition): void {
		const parent = this.pathById.get(definition.parent)
		if (parent === undefined || this.pathById.has(definition.id)) return
		this.place(definition, parent)
		const siblings = this.children.get(definition.parent) ?? []
		siblings.push(definition.id)
		this.children.set(definition.parent, siblings)
		if (definition.type !== 'node') this.leafCount++
	}

	/**
	 * Children that keep their id keep their subtree, under a new path if their name changed.
	 * @returns the ids that left the map, subtrees included
	 */
	replaceChildren(parent: number, definitions: readonly NodeDefinition[]): number[] {
		const parentPath = this.pathById.get(parent)
		if (parentPath === undefined) return []
		const kept = new Set(definitions.map((definition) => definition.id))
		const removed: number[] = []
		for (const id of this.children.get(parent) ?? []) if (!kept.has(id)) this.remove(id, removed)
		this.children.set(parent, [])
		for (const definition of definitions) {
			const old = this.byId.get(definition.id)
			if (!old) {
				this.add(definition)
				continue
			}
			this.unplace(definition.id)
			if (old.type !== 'node') this.leafCount--
			if (definition.type !== 'node') this.leafCount++
			this.place(definition, parentPath)
			this.children.get(parent)!.push(definition.id)
		}
		return removed
	}

	idOf(path: string): number | undefined {
		return this.byPath.get(path)?.id
	}

	pathOf(id: number): string | undefined {
		return id === ROOT_ID ? undefined : this.pathById.get(id)
	}

	definition(path: string): NodeDefinition | undefined {
		return this.byPath.get(path)
	}

	definitionOf(id: number): NodeDefinition | undefined {
		return this.byId.get(id)
	}

	childrenOf(id: number): readonly number[] {
		return this.children.get(id) ?? []
	}

	private place(definition: NodeDefinition, parentPath: string): void {
		const path = `${parentPath}/${definition.name || definition.index}`
		this.byPath.set(path, definition)
		this.pathById.set(definition.id, path)
		this.byId.set(definition.id, definition)
		for (const child of this.children.get(definition.id) ?? []) {
			this.unplace(child)
			this.place(this.byId.get(child)!, path)
		}
	}

	private unplace(id: number): void {
		const path = this.pathById.get(id)
		if (path !== undefined && this.byPath.get(path)?.id === id) this.byPath.delete(path)
	}

	private remove(id: number, removed: number[]): void {
		removed.push(id)
		for (const child of this.children.get(id) ?? []) this.remove(child, removed)
		this.children.delete(id)
		if (this.byId.get(id)?.type !== 'node') this.leafCount--
		this.unplace(id)
		this.pathById.delete(id)
		this.byId.delete(id)
	}

	get size(): number {
		return this.byPath.size
	}

	get leaves(): number {
		return this.leafCount
	}
}

/** Rejects when a request does. */
export async function walkNodeMap(define: (id: number) => Promise<NodeDefinition[]>): Promise<NodeMap> {
	const map = new NodeMap()
	const waiting: number[] = [ROOT_ID]
	let inFlight = 0
	return new Promise((resolve, reject) => {
		const next = (): void => {
			while (inFlight < MAX_IN_FLIGHT && waiting.length > 0) {
				const id = waiting.shift() as number
				inFlight++
				define(id).then((children) => {
					inFlight--
					for (const child of children) {
						map.add(child)
						if (child.type === 'node') waiting.push(child.id)
					}
					next()
				}, reject)
			}
			if (inFlight === 0 && waiting.length === 0) resolve(map)
		}
		next()
	})
}
