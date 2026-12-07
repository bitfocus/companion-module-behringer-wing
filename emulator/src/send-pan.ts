import type { Value } from './tree.ts'

const SEND_PAN = /^(\/(?:ch|aux)\/\d+\/send\/(?:\d+|MX\d+))\/pan$/

/** The console ignores a Set on a send's pan while its pan link is on, plain (1) or reversed (2). */
export function isLinkedSendPan(path: string, valueOf: (path: string) => Value | undefined): boolean {
	const send = SEND_PAN.exec(path)
	if (!send) return false
	const link = valueOf(`${send[1]}/plink`)
	return link === 1 || link === 2
}
