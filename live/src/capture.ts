import { loadSchema } from '../../schema/definitions.ts'
import { Desk, IO } from '../../src/commands/index.ts'
import { match } from '../../src/paths/resolve.ts'
import type { Reading } from './osc-client.ts'
import type { Sandbox } from './sandbox.ts'

export const IGNORED: { pattern: RegExp; why: string }[] = [
	{
		pattern: /^\/cards\/wlive\/\d+\/\$stat\//,
		why: 'SD card status: times, positions and lists move while a card runs',
	},
	{ pattern: /^\/cards\/wlive\/\d+\/\$ctl\//, why: 'SD card commands, not state; their read-back means nothing' },
	{ pattern: /^\/(play|rec)\/\$/, why: 'USB player and recorder transport, file and position' },
]

export const isIgnored = (path: string): boolean => IGNORED.some(({ pattern }) => pattern.test(path))

const GLOBAL_NODES = ['/cfg/solo']
const GLOBAL_LEAVES = [IO.altSwitch, Desk.sendsOnFader, Desk.selectedIndex]

export interface CapturePlan {
	nodes: string[]
	leaves: string[]
}

// Paths on other strips, such as those Clear Solo sets, stay out: they are read back and restored per case.
export function capturePlan(sandbox: Sandbox, declared: string[]): CapturePlan {
	const nodes = [
		...sandbox.strips,
		`/cfg/mon/${sandbox.monitor}`,
		`/cfg/talk/${sandbox.talkback}`,
		`/cards/wlive/${sandbox.card}`,
		`/fx/${sandbox.fx}`,
		`/$ctl/gpio/${sandbox.gpio}`,
		`/io/in/${sandbox.source.replace('.', '/')}`,
		...GLOBAL_NODES,
	]
	const inNode = (path: string): boolean => nodes.some((node) => path.startsWith(`${node}/`))
	const leaves = [...GLOBAL_LEAVES, ...declared.filter((path) => !inNode(path) && match(path) === undefined)]
	return { nodes, leaves: [...new Set(leaves)].filter((path) => !isIgnored(path)) }
}

let settable: string[] | undefined

export function schemaLeaves(node: string): string[] {
	settable ??= [...loadSchema().definitions.values()].filter((d) => d.type !== 'node' && !d.readOnly).map((d) => d.path)
	return settable.filter((path) => path.startsWith(`${node}/`) && !isIgnored(path))
}

/**
 * An entry in a child node first names the steps from the previous entry's node: a leading `.` per step up, then
 * `name.` per step down ("WING Remote Protocols").
 * @returns undefined when the text is not node data
 */
export function parseNodeData(node: string, data: string): Map<string, string> | undefined {
	const values = new Map<string, string>()
	let at: string[] = []
	let last: string | undefined
	for (const entry of data.split(',')) {
		if (entry === '') continue
		const equals = entry.indexOf('=')
		const key = equals < 0 ? '' : entry.slice(0, equals)
		if (equals < 0 || !/^\.*[^.=/]+(\.[^.=/]+)*$/.test(key)) {
			// A comma inside a value, such as a name.
			if (last === undefined) return undefined
			values.set(last, `${values.get(last)},${entry}`)
			continue
		}
		const ups = /^\.*/.exec(key)![0].length
		if (ups > at.length) return undefined
		const steps = key.slice(ups).split('.')
		const name = steps.pop()!
		at = [...at.slice(0, at.length - ups), ...steps]
		last = [node, ...at, name].join('/')
		values.set(last, entry.slice(equals + 1))
	}
	return values
}

export interface CaptureSource {
	getMany(paths: string[]): Promise<Map<string, Reading>>
	nodeData(path: string, retries?: number): Promise<string | undefined>
}

export type Capture = Map<string, Reading>

export interface Capturer {
	capture(): Promise<Capture>
	readonly methods: Map<string, 'node data' | 'leaf by leaf'>
}

export const NO_REPLY = '(no reply)'

const asReading = (path: string, ascii: string): Reading => ({ path, ascii, args: [{ type: 's', value: ascii }] })

/** Node data leaves out `$` leaves, so the settable ones are read leaf by leaf beside it. */
export function openCapturer(source: CaptureSource, plan: CapturePlan): Capturer {
	const methods = new Map<string, 'node data' | 'leaf by leaf'>()
	let leaves: string[] | undefined

	const first = async (): Promise<Capture> => {
		const captured: Capture = new Map()
		const wanted: string[] = []
		let answers = true
		for (const node of plan.nodes) {
			const data = answers ? await source.nodeData(node, 1) : undefined
			const parsed = data === undefined ? undefined : parseNodeData(node, data)
			if (node === plan.nodes[0] && !parsed) answers = false
			if (parsed) {
				methods.set(node, 'node data')
				for (const [path, ascii] of parsed) if (!isIgnored(path)) captured.set(path, asReading(path, ascii))
				wanted.push(...schemaLeaves(node).filter((path) => path.includes('/$')))
			} else {
				methods.set(node, 'leaf by leaf')
				wanted.push(...schemaLeaves(node))
			}
		}
		wanted.push(...plan.leaves)
		const read = await source.getMany(wanted)
		leaves = [...read.keys()]
		for (const [path, reading] of read) captured.set(path, reading)
		return captured
	}

	const again = async (): Promise<Capture> => {
		const captured: Capture = new Map()
		for (const node of plan.nodes) {
			if (methods.get(node) !== 'node data') continue
			const data = await source.nodeData(node)
			const parsed = data === undefined ? undefined : parseNodeData(node, data)
			if (!parsed) throw new Error(`${node} stopped answering node data`)
			for (const [path, ascii] of parsed) if (!isIgnored(path)) captured.set(path, asReading(path, ascii))
		}
		const read = await source.getMany(leaves!)
		for (const path of leaves!) captured.set(path, read.get(path) ?? asReading(path, NO_REPLY))
		return captured
	}

	return {
		methods,
		capture: async () => (leaves === undefined ? first() : again()),
	}
}

export interface Change {
	path: string
	before?: string
	after?: string
}

export function diffCaptures(
	before: Capture,
	after: Capture,
	expected: (path: string) => boolean = () => false,
): Change[] {
	const changes: Change[] = []
	for (const path of new Set([...before.keys(), ...after.keys()])) {
		const [was, now] = [before.get(path)?.ascii, after.get(path)?.ascii]
		if (was === now || isIgnored(path) || expected(path)) continue
		changes.push({ path, ...(was !== undefined && { before: was }), ...(now !== undefined && { after: now }) })
	}
	return changes
}
