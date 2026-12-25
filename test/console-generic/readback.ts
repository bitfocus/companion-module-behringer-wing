import type { CompanionOptionValues } from '@companion-module/base'
import { normalize, type ConsoleModule } from '../console/console-module.ts'
import { numeric, text, type OscArg, type Reply, type WingClient } from '../console/wing-client.ts'
import { definitionOf, kindOf, readsOffByOne, type Kind } from './classify.ts'

export const POLL_MS = 5
export const APPLY_TIMEOUT_MS = 2000

export const sleep = async (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

export async function getOnce(client: WingClient, path: string, timeout = 300): Promise<Reply | undefined> {
	return client.get(path, { timeout, retries: 1 }).catch(() => undefined)
}

export function describe(reply: Reply | undefined): string | undefined {
	if (!reply) return undefined
	const t = text(reply)
	const n = numeric(reply)
	return n === undefined || String(n) === t ? t : `${t} (${Math.round(n * 1000) / 1000})`
}

const FADER_DOWN = -140

/** Whether the console's Get answer shows `want`, within what the parameter's steps allow. */
export function shows(path: string, want: number | string, reply: Reply | undefined): boolean {
	if (!reply) return false
	const kind = kindOf(path)
	const d = definitionOf(path)
	const t = text(reply) ?? ''
	const n = numeric(reply)
	if (typeof want === 'string') {
		if (kind === 'string' && d?.maxLength !== undefined) return t === want.slice(0, d.maxLength)
		return t === want || (n !== undefined && String(n) === want)
	}
	// The console reads these one higher in the text than in the integer, and which one a set means differs by path
	// and protocol, so either counts; the proof reports when they disagree.
	if (readsOffByOne(path)) return n === want || t === String(want)
	switch (kind) {
		case 'fader':
			if (want <= FADER_DOWN) return t === '-oo' || (n !== undefined && n <= FADER_DOWN)
			return n !== undefined && Math.abs(n - want) <= (want > -40 ? 0.3 : 2)
		case 'linear': {
			const span = (d?.max ?? 1) - (d?.min ?? 0)
			const step = d?.steps && d.steps > 1 ? span / (d.steps - 1) : span / 100
			return n !== undefined && Math.abs(n - want) <= step * 1.01 + 1e-6
		}
		case 'log':
			return n !== undefined && Math.abs(n - want) <= Math.abs(want) * 0.03 + 1e-6
		case 'floatEnum':
			return n !== undefined && Math.abs(n - want) < 1e-3
		default:
			return t === String(want)
	}
}

/** A value of the path's kind that differs from what it shows now, for a change made from outside the module. */
export function otherValue(path: string, reply: Reply | undefined): OscArg | undefined {
	const kind: Kind = kindOf(path)
	const d = definitionOf(path)
	const t = text(reply) ?? ''
	const n = numeric(reply)
	switch (kind) {
		case 'fader':
			return { type: 'f', value: n !== undefined && n > -50 ? n - 6 : -20 }
		case 'linear':
		case 'log': {
			const min = d?.min ?? 0
			const max = d?.max ?? 1
			const low = min + (max - min) / 4
			const high = min + ((max - min) * 3) / 4
			return { type: 'f', value: n !== undefined && Math.abs(n - low) > Math.abs(n - high) ? low : high }
		}
		case 'int01':
			return { type: 's', value: t === '1' ? '0' : '1' }
		case 'int':
		case 'int-min1': {
			const min = d?.min ?? 0
			const max = d?.max ?? min + 1
			const now = Number(t)
			return { type: 's', value: String(now + 1 > max || Number.isNaN(now) ? min : now + 1) }
		}
		case 'enum': {
			const items = (d?.items ?? []).map(String)
			if (items.length < 2) return undefined
			return { type: 's', value: items[(items.indexOf(t) + 1) % items.length] }
		}
		case 'string':
			return { type: 's', value: t === 'Gx' ? 'Gy' : 'Gx' }
		default:
			return undefined
	}
}

export function backArg(reply: Reply): OscArg {
	const n = numeric(reply)
	if (reply.args.length === 3 && reply.args[1].type === 'f' && reply.args[2].type === 'f' && n !== undefined) {
		return { type: 'f', value: n }
	}
	return { type: 's', value: text(reply) ?? '' }
}

/**
 * Gets `path` every few ms until `ok` holds for the answer or the timeout ends.
 * @returns the time it took and the last answer
 */
export async function pollUntil(
	client: WingClient,
	path: string,
	ok: (reply: Reply | undefined) => boolean,
	timeout = APPLY_TIMEOUT_MS,
	onReply?: (reply: Reply) => void,
): Promise<{ ok: boolean; ms: number; last: Reply | undefined }> {
	const start = performance.now()
	let last: Reply | undefined
	for (;;) {
		last = await getOnce(client, path, 200)
		if (last) onReply?.(last)
		if (ok(last)) return { ok: true, ms: performance.now() - start, last }
		if (performance.now() - start > timeout) return { ok: false, ms: performance.now() - start, last }
		await sleep(POLL_MS)
	}
}

export async function until(predicate: () => boolean, timeout: number): Promise<number | undefined> {
	const start = performance.now()
	for (;;) {
		if (predicate()) return performance.now() - start
		if (performance.now() - start > timeout) return undefined
		await sleep(POLL_MS)
	}
}

/** Places the action and presses it at once; the module's subscribe reads go out before the press, in order. */
export async function press(module: ConsoleModule, actionId: string, options: CompanionOptionValues): Promise<void> {
	const placed = module.host.placeAction(actionId, normalize(module.host, actionId, options))
	await module.host.catchUp()
	await placed.press()
}
