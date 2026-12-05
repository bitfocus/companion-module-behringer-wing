import { createSocket } from 'node:dgram'

export type ConsoleModel = 'full' | 'compact' | 'rack'

export interface ConsoleIdentity {
	address: string
	name: string
	model: ConsoleModel | undefined
	/** As the console reports it, such as `wing-compact`. */
	modelName: string
	serial: string
	firmware: string
}

/** `ngc-full` is what the protocol document gives for the full console; the Rack's string is unconfirmed. */
const MODEL_NAMES: Record<string, ConsoleModel> = {
	'ngc-full': 'full',
	'wing-full': 'full',
	'wing-compact': 'compact',
	'wing-rack': 'rack',
}

export const MODEL_LABELS: Record<ConsoleModel, string> = { full: 'Full', compact: 'Compact', rack: 'Rack' }

/** The reply to `WING?` on UDP 2222 and to `/?` over OSC share the shape `WING,<ip>,<name>,<model>,<serial>,<fw>`. */
export function parseIdentity(text: string): ConsoleIdentity | undefined {
	const [kind, address, name, modelName, serial, firmware] = text.trim().split(',')
	if (kind !== 'WING' || !address || modelName === undefined || firmware === undefined) return undefined
	return { address, name: name ?? '', model: MODEL_NAMES[modelName], modelName, serial: serial ?? '', firmware }
}

/** Negative when `a` is older than `b`; missing parts count as 0. */
export function compareVersions(a: string, b: string): number {
	const parts = (v: string) => v.split('.').map((n) => Number.parseInt(n, 10) || 0)
	const [pa, pb] = [parts(a), parts(b)]
	for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
		const diff = (pa[i] ?? 0) - (pb[i] ?? 0)
		if (diff !== 0) return diff
	}
	return 0
}

export type ConsoleCheck = { ok: true; warnings: string[] } | { ok: false; reason: string }

/**
 * @param expected the model the user asked for; any known model passes without it
 * @param schemaFirmware the firmware the parameter schema was taken from
 */
export function checkConsole(
	identity: ConsoleIdentity,
	expected?: ConsoleModel,
	schemaFirmware?: string,
): ConsoleCheck {
	if (!identity.model) return { ok: false, reason: `Unknown console model "${identity.modelName}"` }
	if (expected && identity.model !== expected) {
		return { ok: false, reason: `The console is a ${identity.model}, not the ${expected} asked for` }
	}
	const warnings: string[] = []
	if (schemaFirmware && compareVersions(identity.firmware, schemaFirmware) < 0) {
		warnings.push(`Firmware ${identity.firmware} is older than ${schemaFirmware}, which the schema was taken from`)
	}
	return { ok: true, warnings }
}

/** Broadcasts `WING?` to UDP 2222 and collects every console that answers within `waitMs`. */
export async function discoverConsoles(waitMs = 1500): Promise<ConsoleIdentity[]> {
	const socket = createSocket('udp4')
	const found = new Map<string, ConsoleIdentity>()
	socket.on('message', (data) => {
		const identity = parseIdentity(data.toString('latin1'))
		if (identity) found.set(identity.address, identity)
	})
	await new Promise<void>((resolve) => socket.bind(0, resolve))
	socket.setBroadcast(true)
	socket.send('WING?', 2222, '255.255.255.255')
	await new Promise((resolve) => setTimeout(resolve, waitMs))
	socket.close()
	return [...found.values()]
}
