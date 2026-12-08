import { ROOT_ID, type NodeDefinition } from './protocol.js'

const MAX_IN_FLIGHT = 64

export class NodeMap {
	private readonly byPath = new Map<string, NodeDefinition>()
	private readonly pathById = new Map<number, string>([[ROOT_ID, '']])
	private leafCount = 0

	/** Ignores a definition whose parent is not in the map yet. */
	add(definition: NodeDefinition): void {
		const parent = this.pathById.get(definition.parent)
		if (parent === undefined || this.pathById.has(definition.id)) return
		const path = `${parent}/${definition.name || definition.index}`
		this.byPath.set(path, definition)
		this.pathById.set(definition.id, path)
		if (definition.type !== 'node') this.leafCount++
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
