import { baselineValue, type Tree, type Value } from './tree.ts'

/** Current parameter values, kept apart from the definitions they belong to. */
export interface ValueStore {
	/** A `$` twin such as `/ch/1/$fdr` reads as its path `/ch/1/fdr` until the twin itself is set. */
	get(path: string): Value | undefined
	/** Setting a path drops the value its `$` twin was set to, so the twin follows the path again. */
	set(path: string, value: Value): void
	/** The values that differ from the baseline, in the order they were first set. */
	changed(): Map<string, Value>
	/** Back to the baseline with the startup values laid over it. */
	reset(): void
}

export function createValueStore(tree: Tree, startup: ReadonlyMap<string, Value> = new Map()): ValueStore {
	let values = new Map(startup)

	const twinOf = (path: string): string | undefined => {
		const slash = path.lastIndexOf('/')
		const name = path.slice(slash + 1)
		return name.startsWith('$') ? undefined : `${path.slice(0, slash)}/$${name}`
	}
	const plainOf = (twin: string): string | undefined => {
		const slash = twin.lastIndexOf('/')
		const name = twin.slice(slash + 1)
		if (!name.startsWith('$')) return undefined
		const plain = `${twin.slice(0, slash)}/${name.slice(1)}`
		const type = tree.lookup(twin)?.type
		return type !== undefined && tree.lookup(plain)?.type === type ? plain : undefined
	}

	const get = (path: string): Value | undefined => {
		const stored = values.get(path)
		if (stored !== undefined) return stored
		const plain = plainOf(path)
		if (plain !== undefined) return get(plain)
		const definition = tree.lookup(path)
		return definition ? baselineValue(definition) : undefined
	}

	return {
		get,
		set: (path, value) => {
			values.set(path, value)
			const twin = twinOf(path)
			if (twin !== undefined) values.delete(twin)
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
