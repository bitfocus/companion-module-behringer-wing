import { formatAscii } from './format.ts'
import type { Problem } from './log.ts'
import type { Message } from './transport.ts'
import type { Tree } from './tree.ts'
import type { ValueStore } from './values.ts'

/** The only node whose `?` query is modelled; every node answers a plain Get with its child names. */
const DESCRIBED_NODE = '/$ctl/lib'

export interface NodeResponse {
	reply?: Message
	problem?: Problem
}

/** The answer to a message on a node path. */
export function respondToNode(tree: Tree, values: ValueStore, message: Message, children: string[]): NodeResponse {
	const { address, args } = message
	if (args.length === 0) {
		return { reply: { address, args: children.map((name) => ({ type: 's', value: name })) } }
	}
	if (address !== DESCRIBED_NODE) return { problem: 'node-unanswered' }
	if (args.length === 1 && args[0].type === 's' && args[0].value === '?') {
		const text = children.map((name) => describeChild(tree, values, `${address}/${name}`, name)).join('\n')
		return { reply: { address, args: [{ type: 's', value: text }] } }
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
