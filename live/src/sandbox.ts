import { readFileSync } from 'node:fs'

/** The targets a Live Run may change. Strips come first-match-wins, so a selector that offers channels takes the channel. */
export interface Sandbox {
	strips: string[]
	monitor: string
	talkback: string
	card: string
	fx: string
	gpio: string
	/** An input source as `<group>.<number>`, such as `USR.48`. */
	source: string
}

export const DEFAULT_SANDBOX: Sandbox = {
	strips: ['/ch/40', '/aux/8', '/bus/16', '/mtx/8', '/main/4', '/dca/16'],
	monitor: '1',
	talkback: 'A',
	card: '1',
	fx: '1',
	gpio: '1',
	source: 'USR.48',
}

/** A JSON file with any of the Sandbox fields; the rest keep their defaults. */
export function loadSandbox(file: string | undefined): Sandbox {
	if (!file) return DEFAULT_SANDBOX
	const read = JSON.parse(readFileSync(file, 'utf8')) as Partial<Sandbox>
	return { ...DEFAULT_SANDBOX, ...read }
}
