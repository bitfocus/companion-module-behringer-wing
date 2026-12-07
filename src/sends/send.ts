import { optionToString } from '../options.js'
import { parseStrip, sendPath, SEND_LEAVES, type SendLeaf, type Strip, type StripKind } from '../paths/index.js'

export type SendOptions = { src: string; dest: string }
// An expression can give several sources as one comma-separated text.
export type SendSourcesOptions = { src: string | string[]; dest: string }
export type SendTapPart = { tap: string }
export type Skipped = { warning: string }
type Resolved = { path: string; value?: string | number }
type Skip = { send: string; reason: string }

const StripNames: Record<string, string> = {
	ch: 'Channel',
	aux: 'Aux',
	bus: 'Bus',
	main: 'Main',
	mtx: 'Matrix',
}

const LeafNames: Record<SendLeaf, string> = {
	on: 'mute',
	lvl: 'level',
	pan: 'pan',
	mode: 'mode',
	pre: 'pre switch',
	plink: 'pan link',
	pon: 'pre always on',
}

function describeStrip(id: string): string {
	const [, type, num] = id.split('/')
	const name = StripNames[type]
	return name && num ? `${name} ${num}` : id
}

function sendExists(src: Strip, dest: Strip): boolean {
	return (
		(SEND_LEAVES as Partial<Record<StripKind, Partial<Record<StripKind, unknown>>>>)[src.kind]?.[dest.kind] !==
		undefined
	)
}

function check(src: string, dest: string, part: SendLeaf | SendTapPart): Resolved | { skip: Skip } {
	const skipped = (reason: string) => ({ skip: { send: `${describeStrip(src)} → ${describeStrip(dest)}`, reason } })
	const from = parseStrip(src)
	const to = parseStrip(dest)
	if (!from || !to || !sendExists(from, to)) return skipped('no such send')

	if (typeof part === 'string') {
		const path = sendPath(from, to, part)
		return path ? { path } : skipped(`it has no ${LeafNames[part]}`)
	}

	const { tap } = part
	const mode = sendPath(from, to, 'mode')
	if (mode) {
		if (tap === 'PRE' || tap === 'POST' || tap === 'GRP') return { path: mode, value: tap }
		return skipped(`it has no ${tap} tap`)
	}
	const pre = sendPath(from, to, 'pre')!
	if (tap === 'PRE' || tap === 'POST') return { path: pre, value: tap === 'PRE' ? 1 : 0 }
	return skipped(`it has no ${tap === 'GRP' ? 'Group' : tap} tap, only Pre or Post`)
}

function describeSkips(skips: Skip[]): string | undefined {
	const byReason = new Map<string, string[]>()
	for (const { send, reason } of skips) byReason.set(reason, [...(byReason.get(reason) ?? []), send])
	const warnings = [...byReason].map(
		([reason, sends]) => `${sends.length > 1 ? 'Sends' : 'Send'} ${sends.join(', ')} skipped: ${reason}`,
	)
	return warnings.length > 0 ? warnings.join('; ') : undefined
}

export function resolveSend(src: string, dest: string, leaf: SendLeaf): { path: string } | Skipped
export function resolveSend(src: string, dest: string, tap: SendTapPart): Required<Resolved> | Skipped
export function resolveSend(src: string, dest: string, part: SendLeaf | SendTapPart): Resolved | Skipped
export function resolveSend(src: string, dest: string, part: SendLeaf | SendTapPart): Resolved | Skipped {
	const { sends, warning } = resolveEach([src], dest, part)
	return sends[0] ?? { warning: warning! }
}

/** An expression gives the sources as one comma-separated text. */
export function parseSendSources(raw: unknown): string[] {
	const sources = Array.isArray(raw) ? raw.map(optionToString) : optionToString(raw).split(',')
	return [...new Set(sources.map((source) => source.trim()).filter((source) => source !== ''))]
}

/** A source that is the destination is skipped without a warning, so "all busses" can target one of them. */
export function resolveSends(
	sources: string[],
	dest: string,
	leaf: SendLeaf,
): { sends: { path: string }[]; warning?: string }
export function resolveSends(
	sources: string[],
	dest: string,
	tap: SendTapPart,
): { sends: Required<Resolved>[]; warning?: string }
export function resolveSends(
	sources: string[],
	dest: string,
	part: SendLeaf | SendTapPart,
): { sends: Resolved[]; warning?: string }
export function resolveSends(
	sources: string[],
	dest: string,
	part: SendLeaf | SendTapPart,
): { sends: Resolved[]; warning?: string } {
	const others = sources.filter((src) => src !== dest)
	return resolveEach(others, dest, part)
}

function resolveEach(
	sources: string[],
	dest: string,
	part: SendLeaf | SendTapPart,
): { sends: Resolved[]; warning?: string } {
	const sends: Resolved[] = []
	const skips: Skip[] = []
	for (const src of sources) {
		const send = check(src, dest, part)
		if ('skip' in send) skips.push(send.skip)
		else sends.push(send)
	}
	const warning = describeSkips(skips)
	return warning ? { sends, warning } : { sends }
}
