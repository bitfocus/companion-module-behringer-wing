import type osc from 'osc'
import type { EmulatorStatus } from '../index.ts'
import type { LogEntry } from '../log.ts'

/** Fits a loopback `ip:port`, so the addresses of most lines align. */
const PEER_WIDTH = 15
const MESSAGE_WIDTH = 26

/** A log entry as one live-print line. */
export function formatEntry(entry: LogEntry): string {
	const arrow = entry.direction === 'in' ? '←' : '→'
	const message = entry.args.length === 0 ? entry.address : `${entry.address} ${formatArgs(entry.args)}`
	const prefix = `${formatTime(entry.time)} ${arrow} ${entry.peer.padEnd(PEER_WIDTH)} `
	return entry.problem ? `${prefix}${message.padEnd(MESSAGE_WIDTH)} ! ${entry.problem}` : prefix + message
}

function formatTime(time: number): string {
	const date = new Date(time)
	const two = (n: number): string => String(n).padStart(2, '0')
	return `${two(date.getHours())}:${two(date.getMinutes())}:${two(date.getSeconds())}.${String(date.getMilliseconds()).padStart(3, '0')}`
}

function formatArgs(args: osc.MetaArgument[]): string {
	const tags = args.map((arg) => arg.type).join('')
	return [`,${tags}`, ...args.map(formatArg)].join(' ')
}

function formatArg(arg: osc.MetaArgument): string {
	switch (arg.type) {
		case 's':
			return JSON.stringify(arg.value)
		case 'i':
			return String(arg.value)
		case 'f': {
			// OSC floats are float32; seven digits drop the noise of widening them to a double.
			const value = Number(arg.value.toPrecision(7))
			return Number.isInteger(value) ? value.toFixed(1) : String(value)
		}
		case 'b':
			return `<${arg.value.length} bytes>`
	}
}

/** The module sends these every few seconds; `status` covers what they tell. */
const HIDDEN_BY_DEFAULT = new Set(['/?', '/*', '/*S', 'meters:renew'])

/**
 * Which addresses the live print shows. No pattern hides `/?` and `/*S`, `all` shows everything, and anything else
 * is a glob where `*` matches any run of characters, `/` included, and `?` one character.
 */
export function createFilter(pattern?: string): (address: string) => boolean {
	if (pattern === undefined) return (address) => !HIDDEN_BY_DEFAULT.has(address)
	if (pattern === 'all') return () => true
	const source = [...pattern]
		.map((char) => (char === '*' ? '.*' : char === '?' ? '.' : char.replace(/[\\^$.|+()[\]{}]/, '\\$&')))
		.join('')
	const regex = new RegExp(`^${source}$`)
	return (address) => regex.test(address)
}

export function formatStatus(status: EmulatorStatus, now: number): string[] {
	const holder = status.holder
		? `${status.holder.peer}, renewed ${((now - status.holder.renewedAt) / 1000).toFixed(1)} s ago`
		: 'none'
	const meters = status.meters.map(
		(report) =>
			`${report.peer} id ${report.id}, ${report.meters} meter${report.meters === 1 ? '' : 's'} to UDP ${report.udpPort ?? '(no port yet)'}, renewed ${((now - report.renewedAt) / 1000).toFixed(1)} s ago`,
	)
	const count = status.nativeClients ?? 0
	const clients = count === 0 ? '' : `, ${count} client${count === 1 ? '' : 's'}`
	return [
		`Model         ${status.model}`,
		`Bind address  ${status.host}:${status.port}`,
		`Subscription  ${holder}`,
		`Native port   ${status.host}:${status.nativePort}${clients}`,
		...(meters.length === 0
			? ['Meters        none']
			: meters.map((line, i) => `${i === 0 ? 'Meters' : ''}`.padEnd(14) + line)),
	]
}
