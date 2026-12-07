interface Common {
	unit?: string
	/** Clients cannot set it; the console surface still can. */
	readOnly?: true
}

export interface FloatDefinition extends Common {
	type: 'float'
	/** The raw 0..1 value runs from min to max, so min can be the higher bound. */
	min: number
	max: number
	/** Positions from min to max inclusive, not a step size. */
	steps?: number
	/** How the raw 0..1 value maps onto the range; linear when absent. */
	scale?: 'log' | 'fader'
}

export interface IntDefinition extends Common {
	type: 'int'
	/** The Set range; the stored value is in Set terms. */
	min: number
	max: number
	/** Added to the stored value for the int a Get or an event reports, for the params a Get reads one lower than their Set. */
	readOffset?: number
	/** Added to the stored value for the ascii text, for the params the console shows shifted from their int. */
	displayOffset?: number
}

export interface StringDefinition extends Common {
	type: 'string'
	maxLength?: number
	/** Holds comma-separated names, which a node query reports as a list. */
	list?: true
}

export interface EnumDefinition extends Common {
	type: 'enum'
	items: string[]
}

export type Definition = FloatDefinition | IntDefinition | StringDefinition | EnumDefinition

export type Value = number | string

/** The parameter definitions the Emulator serves. Holds no values. */
export interface Tree {
	/** Leaves only; a node is not a parameter. */
	lookup(path: string): Definition | undefined
	/** Leaf paths. */
	paths(): Iterable<string>
	/** The names directly under a node, in tree order; undefined when the path is not a node. */
	children(path: string): string[] | undefined
}

/** Marks a node that the record lists explicitly, so it keeps its place among its siblings. */
export interface NodeEntry {
	type: 'node'
}

/** Every proper prefix of a path in the record is a node; children keep the record's order. */
export function treeFromRecord(record: Record<string, Definition | NodeEntry>): Tree {
	const definitions = new Map<string, Definition>()
	const children = new Map<string, string[]>()
	const addNode = (path: string): void => {
		if (children.has(path)) return
		children.set(path, [])
		addChild(path)
	}
	const addChild = (path: string): void => {
		const slash = path.lastIndexOf('/')
		if (slash <= 0) return
		const parent = path.slice(0, slash)
		addNode(parent)
		children.get(parent)?.push(path.slice(slash + 1))
	}
	for (const [path, entry] of Object.entries(record)) {
		if (entry.type === 'node') {
			addNode(path)
		} else {
			definitions.set(path, entry)
			addChild(path)
		}
	}
	return {
		lookup: (path) => definitions.get(path),
		paths: () => definitions.keys(),
		children: (path) => children.get(path),
	}
}

/** The startup value of a parameter before any state is laid over it. */
export function baselineValue(definition: Definition): Value {
	switch (definition.type) {
		case 'float':
		case 'int':
			return clampToRange(definition, 0)
		case 'string':
			return ''
		case 'enum':
			return definition.items[0] ?? ''
	}
}

/** `value` held between the range's bounds, whichever of min and max is the lower. */
export function clampToRange({ min, max }: { min: number; max: number }, value: number): number {
	return Math.min(Math.max(value, Math.min(min, max)), Math.max(min, max))
}
