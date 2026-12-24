import { definitionOf } from './classify.ts'

// The console has a `$g` or `$vph` on an input strip only while its input is a source with a headamp.
const TWIN = /^(\/(?:ch|aux)\/\d+)\/in\/set\/\$(g|vph)$/

export const PREAMP_GROUP = 'LCL'

function localInputs(): number {
	let n = 0
	while (definitionOf(`/io/in/${PREAMP_GROUP}/${n + 1}/g`)) n++
	return n
}

// The last local input: a show patches it least often.
export const PREAMP_INPUT = localInputs()

export function isPreampTwin(path: string): boolean {
	return TWIN.test(path)
}

export function sourceLeaves(path: string): { group: string; input: string } | undefined {
	const match = TWIN.exec(path)
	if (!match) return undefined
	return { group: `${match[1]}/in/conn/grp`, input: `${match[1]}/in/conn/in` }
}

/** The headamp leaf that `path` sets while its strip's input is `group` `input`; undefined for a source without one. */
export function headampLeaf(path: string, group: string, input: string | number): string | undefined {
	const match = TWIN.exec(path)
	if (!match) return undefined
	const leaf = `/io/in/${group}/${input}/${match[2]}`
	return definitionOf(leaf) ? leaf : undefined
}

export function preampLeaf(path: string): string | undefined {
	return PREAMP_INPUT > 0 ? headampLeaf(path, PREAMP_GROUP, PREAMP_INPUT) : undefined
}

// The console rounds a twin to the steps of the headamp its strip is patched to, which can be coarser than `$g`'s.
export function gridOf(path: string): ReturnType<typeof definitionOf> {
	return definitionOf((isPreampTwin(path) && preampLeaf(path)) || path)
}
