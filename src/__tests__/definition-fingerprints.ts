import { createHash } from 'node:crypto'

/** The serialisable definitions of one desk model, as handed to Companion. */
export interface DefinitionSet {
	actions: Record<string, unknown>
	feedbacks: Record<string, unknown>
	variables: { variableId: string }[]
	presets: [{ id: string }[], Record<string, unknown>]
}

/** Drops functions and undefined, as JSON does; this is what Companion receives. */
function toPlain<T>(value: T): T {
	return JSON.parse(JSON.stringify(value, (_key, v: unknown) => (typeof v === 'function' ? undefined : v))) as T
}

/** Keys sorted so the hash only moves when the content does. */
function stableJson(plain: unknown): string {
	return JSON.stringify(plain, (_key, v: unknown) =>
		v && typeof v === 'object' && !Array.isArray(v)
			? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
			: v,
	)
}

function hash(value: unknown, length = 12): string {
	return createHash('sha256').update(stableJson(value)).digest('hex').slice(0, length)
}

/**
 * Builds the fingerprint text: per kind a `<kind> <count> <hash>` line over the whole ordered list (pins order and
 * anything the entries miss), then one `<kind>/<id> <hash>` line per entry.
 * Variables are grouped by id with digit runs replaced by `#` (e.g. `ch#_name`), since one line per variable id
 * would be ~17k lines; the group hash covers its members in order.
 */
export function fingerprint(definitions: DefinitionSet): string {
	// Entries a model leaves undefined must vanish here too, as they do for Companion.
	const defs = toPlain(definitions)
	const [sections, presets] = defs.presets
	const variableGroups = new Map<string, unknown[]>()
	for (const variable of defs.variables) {
		const key = variable.variableId.replace(/\d+/g, '#')
		const group = variableGroups.get(key) ?? []
		group.push(variable)
		variableGroups.set(key, group)
	}

	const kinds: [string, unknown, [string, unknown][]][] = [
		['actions', defs.actions, Object.entries(defs.actions)],
		['feedbacks', defs.feedbacks, Object.entries(defs.feedbacks)],
		['variables', defs.variables, [...variableGroups]],
		['presetSections', sections, sections.map((section) => [section.id, section])],
		['presets', presets, Object.entries(presets)],
	]
	const counts = (whole: unknown) => (Array.isArray(whole) ? whole.length : Object.keys(whole as object).length)

	const lines = kinds.map(([kind, whole]) => `${kind} ${counts(whole)} ${hash(whole, 16)}`)
	for (const [kind, , entries] of kinds) {
		for (const [id, value] of entries) lines.push(`${kind}/${id} ${hash(value)}`)
	}
	return lines.join('\n') + '\n'
}

/** Keys (first word of each line) that were added, removed or whose value changed between two fingerprint texts. */
export function diffFingerprints(
	before: string,
	after: string,
): { added: string[]; removed: string[]; changed: string[] } {
	const parse = (text: string) =>
		new Map(
			text
				.split('\n')
				.filter((line) => line.trim() !== '')
				.map((line) => {
					const space = line.indexOf(' ')
					return [line.slice(0, space), line.slice(space + 1)] as const
				}),
		)
	const old = parse(before)
	const now = parse(after)
	return {
		added: [...now.keys()].filter((key) => !old.has(key)),
		removed: [...old.keys()].filter((key) => !now.has(key)),
		changed: [...now.keys()].filter((key) => old.has(key) && old.get(key) !== now.get(key)),
	}
}
