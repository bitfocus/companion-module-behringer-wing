/**
 * The strips and the FX slot a console run may change. Channel 40 is a member of DCA 16 on the test console, and
 * FX 4 is in no insert.
 */
export const SANDBOX_NODES = ['/ch/40', '/dca/16', '/bus/16', '/mtx/8', '/fx/4'] as const

/** Leaves outside the Sandbox nodes that a run may change; none of them is part of a node dump. */
export const SANDBOX_EXTRA_LEAVES = ['/$ctl/$stat/selidx'] as const

const NODE_REQUESTS = new Set(['*', '?', '#'])

// A disruptive case names the leaves it changes beyond the Sandbox; they are open to sets only while it runs.
const caseLeaves = new Set<string>()

export function widenSandbox(leaves: readonly string[]): void {
	for (const leaf of leaves) caseLeaves.add(leaf)
}

export function narrowSandbox(): void {
	caseLeaves.clear()
}

export function isSandboxed(address: string): boolean {
	if ((SANDBOX_EXTRA_LEAVES as readonly string[]).includes(address) || caseLeaves.has(address)) return true
	return SANDBOX_NODES.some((node) => address === node || address.startsWith(`${node}/`))
}

/** A message changes the console unless it has no argument or asks a node for its data, children or ranges. */
export function isSet(args: readonly { type: string; value: unknown }[]): boolean {
	if (args.length === 0) return false
	return !(args.length === 1 && args[0].type === 's' && NODE_REQUESTS.has(String(args[0].value)))
}

// `/*S` and the other `/*` addresses are the Subscription and identity requests, not parameter sets.
export function isAllowed(address: string, args: readonly { type: string; value: unknown }[]): boolean {
	if (address.startsWith('/*') || address === '/?') return true
	return !isSet(args) || isSandboxed(address)
}

export function assertSandboxed(address: string, args: readonly { type: string; value: unknown }[]): void {
	if (!isAllowed(address, args)) throw new Error(`Refused a set outside the Sandbox: ${address}`)
}
