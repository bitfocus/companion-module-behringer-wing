import { parseStrip, sendSelPath, type SendLeaf } from '../paths/index.js'
import {
	describeSendNode,
	getInvalidSendWarning,
	getStringWithVariables,
	optionToString,
	type SendSourcesOptions,
	type WithOptions,
} from './utils.js'

export type SendCommand<T> = T | { warning: string }

const LeafNames: Record<SendLeaf, string> = {
	on: 'mute',
	lvl: 'level',
	pan: 'pan',
	mode: 'mode',
	pre: 'pre switch',
	plink: 'pan link',
	pon: 'pre always on',
}

/** An expression gives the sources as one comma-separated text. */
export function getSendSources(event: WithOptions<Partial<SendSourcesOptions>>): string[] {
	const raw = event.options.src
	const sources = Array.isArray(raw) ? raw.map(optionToString) : optionToString(raw).split(',')
	return [...new Set(sources.map((source) => source.trim()).filter((source) => source !== ''))]
}

export function sendLeafTarget(src: string, dest: string, leaf: SendLeaf): SendCommand<{ path: string }> {
	const invalid = getInvalidSendWarning(src, dest)
	if (invalid) return { warning: invalid }
	const path = sendSelPath(src, dest, leaf)
	if (path) return { path }
	const send = `Send ${describeSendNode(src)} → ${describeSendNode(dest)}`
	const exists = parseStrip(src) && parseStrip(dest) && sendSelPath(src, dest, 'on')
	return { warning: exists ? `${send} skipped: it has no ${LeafNames[leaf]}` : `${send} skipped: no such send` }
}

export function combineSendWarnings(warnings: string[]): string | undefined {
	const byReason = new Map<string, string[]>()
	const other: string[] = []
	for (const warning of warnings) {
		const match = /^Send (.+?) skipped: (.+)$/.exec(warning)
		if (!match) {
			other.push(warning)
			continue
		}
		const [, send, reason] = match
		byReason.set(reason, [...(byReason.get(reason) ?? []), send])
	}
	const grouped = [...byReason].map(
		([reason, sends]) => `${sends.length > 1 ? 'Sends' : 'Send'} ${sends.join(', ')} skipped: ${reason}`,
	)
	const all = [...grouped, ...other]
	return all.length > 0 ? all.join('; ') : undefined
}

/** A source that is the destination is skipped without a warning, so "all busses" can target one of them. */
export function eachPickedSend<T extends object>(
	event: WithOptions<Partial<SendSourcesOptions>>,
	command: (src: string, dest: string) => SendCommand<T>,
): { commands: T[]; warning?: string } {
	const dest = getStringWithVariables(event, 'dest')
	const commands: T[] = []
	const warnings: string[] = []
	for (const src of getSendSources(event)) {
		if (src === dest) continue
		const result = command(src, dest)
		if ('warning' in result) warnings.push(result.warning)
		else commands.push(result)
	}
	return { commands, warning: combineSendWarnings(warnings) }
}
