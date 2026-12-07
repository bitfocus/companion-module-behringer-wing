import { parseStrip, sendPath, SEND_LEAVES, type SendLeaf, type Strip, type StripKind } from '../paths/index.js'

export type SendTapPart = { tap: string }
export type Skipped = { warning: string }

const EndpointNames: Record<string, string> = {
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

export function describeSendNode(id: string): string {
	const [, type, num] = id.split('/')
	const name = EndpointNames[type]
	return name && num ? `${name} ${num}` : id
}

function sendExists(src: Strip, dest: Strip): boolean {
	return (
		(SEND_LEAVES as Partial<Record<StripKind, Partial<Record<StripKind, unknown>>>>)[src.kind]?.[dest.kind] !==
		undefined
	)
}

export function resolveSend(src: string, dest: string, leaf: SendLeaf): { path: string } | Skipped
export function resolveSend(
	src: string,
	dest: string,
	tap: SendTapPart,
): { path: string; value: string | number } | Skipped
export function resolveSend(
	src: string,
	dest: string,
	part: SendLeaf | SendTapPart,
): { path: string; value?: string | number } | Skipped
export function resolveSend(
	src: string,
	dest: string,
	part: SendLeaf | SendTapPart,
): { path: string; value?: string | number } | Skipped {
	const skipped = (reason: string): Skipped => ({
		warning: `Send ${describeSendNode(src)} → ${describeSendNode(dest)} skipped: ${reason}`,
	})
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
