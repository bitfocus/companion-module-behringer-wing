import { baselineValue, type Tree, type Value } from './tree.ts'

/** Current parameter values, kept apart from the definitions they belong to. */
export interface ValueStore {
	get(path: string): Value | undefined
	set(path: string, value: Value): void
	/** The values that differ from the baseline, in the order they were first set. */
	changed(): Map<string, Value>
	/** Back to the baseline with the startup values laid over it. */
	reset(): void
}

export function createValueStore(tree: Tree, startup: ReadonlyMap<string, Value> = new Map()): ValueStore {
	let values = new Map(startup)
	return {
		get: (path) => {
			const stored = values.get(path)
			if (stored !== undefined) return stored
			const definition = tree.lookup(path)
			return definition ? baselineValue(definition) : undefined
		},
		set: (path, value) => {
			values.set(path, value)
		},
		changed: () =>
			new Map(
				[...values].filter(([path, value]) => {
					const definition = tree.lookup(path)
					return definition !== undefined && value !== baselineValue(definition)
				}),
			),
		reset: () => {
			values = new Map(startup)
		},
	}
}
