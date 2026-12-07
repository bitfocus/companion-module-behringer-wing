export interface DumpLeaf {
	path: string
	value: string
}

function splitTokens(dump: string): string[] {
	const tokens: string[] = []
	let current = ''
	let quoted = false
	for (const char of dump) {
		if (char === "'") quoted = !quoted
		if (char === ',' && !quoted) {
			tokens.push(current)
			current = ''
		} else {
			current += char
		}
	}
	if (current !== '') tokens.push(current)
	return tokens.filter((t) => t !== '')
}

/**
 * Flattens a `,s *` node dump such as `in.set.srcauto=0,altsrc=0,.conn.grp=A` below `/ch/40` into leaves, in dump
 * order. Each leading `.` climbs one level from the node of the previous leaf; quotes around a value are dropped.
 */
export function parseNodeDump(node: string, dump: string): DumpLeaf[] {
	const leaves: DumpLeaf[] = []
	let stack: string[] = []
	for (const token of splitTokens(dump)) {
		const eq = token.indexOf('=')
		if (eq < 0) continue
		let key = token.slice(0, eq)
		let value = token.slice(eq + 1)
		while (key.startsWith('.')) {
			stack = stack.slice(0, -1)
			key = key.slice(1)
		}
		const parts = key.split('.')
		const leaf = parts.pop() as string
		stack = [...stack, ...parts]
		if (value.startsWith("'") && value.endsWith("'") && value.length >= 2) value = value.slice(1, -1)
		leaves.push({ path: [node, ...stack, leaf].join('/'), value })
	}
	return leaves
}
