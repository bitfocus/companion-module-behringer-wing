import { sendTapSelPath } from '../paths/index.js'
import { describeSendNode, getInvalidSendWarning } from './utils.js'

/**
 * @returns the path and value that put the send from `src` to `dest` on `tap` (PRE, POST or GRP), or a warning
 * when the send does not exist or has no such tap
 */
export function sendTapCommand(
	src: string,
	dest: string,
	tap: string,
): { path: string; value: string | number } | { warning: string } {
	const invalid = getInvalidSendWarning(src, dest)
	if (invalid) return { warning: invalid }
	const send = `Send ${describeSendNode(src)} → ${describeSendNode(dest)}`
	const target = sendTapSelPath(src, dest)
	if (!target) return { warning: `${send} skipped: no such send` }

	if (target.kind === 'pre') {
		if (tap === 'PRE' || tap === 'POST') return { path: target.path, value: tap === 'PRE' ? 1 : 0 }
		return { warning: `${send} skipped: it has no ${tap === 'GRP' ? 'Group' : tap} tap, only Pre or Post` }
	}
	if (tap === 'PRE' || tap === 'POST' || tap === 'GRP') return { path: target.path, value: tap }
	return { warning: `${send} skipped: it has no ${tap} tap` }
}
