import { formatAscii } from './format.ts'
import type { Problem } from './log.ts'
import { applyConsoleValue } from './set-rules.ts'
import type { Message } from './transport.ts'
import type { Tree } from './tree.ts'
import type { ValueStore } from './values.ts'

/** The only node whose `?` query is modelled; every node answers a plain Get with its child names. */
const DESCRIBED_NODE = '/$ctl/lib'

const QUERIES = new Set(['*', '?', '#'])

export interface NodeResponse {
	reply?: Message
	problem?: Problem
	changed?: string[]
}

/** The children the current modes show; undefined for a leaf or an unknown path. */
export type ChildrenOf = (path: string) => string[] | undefined

/** The answer to a message on a node path. */
export function respondToNode(tree: Tree, values: ValueStore, message: Message, childrenOf: ChildrenOf): NodeResponse {
	const { address, args } = message
	const children = childrenOf(address) ?? []
	if (args.length === 0) {
		return { reply: { address, args: children.map((name) => ({ type: 's', value: name })) } }
	}
	const text = args.length === 1 && args[0].type === 's' ? args[0].value : undefined
	if (text === '*') {
		return { reply: { address, args: [{ type: 's', value: dump(tree, values, address, childrenOf) }] } }
	}
	if (text !== undefined && !QUERIES.has(text)) {
		const { status, changed } = setNodeData(tree, values, address, childrenOf, text)
		return { reply: { address: `${address}*`, args: [{ type: 's', value: status }] }, changed }
	}
	if (address !== DESCRIBED_NODE) return { problem: 'node-unanswered' }
	if (text === '?') {
		const lines = children.map((name) => describeChild(tree, values, `${address}/${name}`, name)).join('\n')
		return { reply: { address, args: [{ type: 's', value: lines }] } }
	}
	return { problem: 'node-unanswered' }
}

/** One line of the `?` text, in the list shape the module's scene list parsing expects. */
function describeChild(tree: Tree, values: ValueStore, path: string, name: string): string {
	const definition = tree.lookup(path)
	const value = values.get(path)
	if (!definition || value === undefined) return `${name}  node`
	if (definition.type === 'string' && definition.list) return `${name}  list [${value}]`
	return `${name}  ${formatAscii(definition, value)}`
}

/**
 * The node's snap data: settable leaves only, each entry followed by a comma. An entry in a child node names the
 * steps to it from the previous entry's node: one leading `.` per step up, then `name.` per step down.
 */
function dump(tree: Tree, values: ValueStore, address: string, childrenOf: ChildrenOf): string {
	let at: string[] = []
	let text = ''
	const walk = (steps: string[]): void => {
		const path = [address, ...steps].join('/')
		for (const name of childrenOf(path) ?? []) {
			if (name.startsWith('$')) continue
			const child = `${path}/${name}`
			if (childrenOf(child)) {
				walk([...steps, name])
				continue
			}
			const definition = tree.lookup(child)
			const value = values.get(child)
			if (!definition || definition.readOnly || value === undefined) continue
			let shared = 0
			while (shared < at.length && shared < steps.length && at[shared] === steps[shared]) shared++
			const down = steps.slice(shared).map((step) => `${step}.`)
			text += `${'.'.repeat(at.length - shared)}${down.join('')}${name}=${formatAscii(definition, value)},`
			at = steps
		}
	}
	walk([])
	return text
}

/**
 * Applies `name=value` entries in the dump's notation, in order, up to the first error; the leaves set before it keep
 * their new values. Unverified on a console: the statuses for each error and whether a console stops at the first.
 */
function setNodeData(
	tree: Tree,
	values: ValueStore,
	address: string,
	childrenOf: ChildrenOf,
	text: string,
): { status: string; changed: string[] } {
	const changed: string[] = []
	let at: string[] = []
	for (const entry of text.split(',')) {
		if (entry === '') continue
		const equals = entry.indexOf('=')
		if (equals < 0) return { status: 'INCOMPLETE DATA', changed }
		const key = entry.slice(0, equals)
		const ups = /^\.*/.exec(key)![0].length
		if (ups > at.length) return { status: 'STACK EMPTY', changed }
		const steps = key.slice(ups).split('.')
		const name = steps.pop()!
		at = [...at.slice(0, at.length - ups), ...steps]
		const path = [address, ...at, name].join('/')
		if (childrenOf(path)) return { status: 'NODE IS NOT PAR', changed }
		const definition = tree.lookup(path)
		if (!definition || !childrenOf([address, ...at].join('/'))?.includes(name)) {
			return { status: 'NODE NOT FOUND', changed }
		}
		if (definition.readOnly) return { status: 'VALUE ERROR', changed }
		const outcome = applyConsoleValue(definition, { type: 's', value: entry.slice(equals + 1) })
		if (outcome.value === undefined) return { status: 'VALUE ERROR', changed }
		values.set(path, outcome.value)
		changed.push(path)
	}
	return { status: 'OK', changed }
}
