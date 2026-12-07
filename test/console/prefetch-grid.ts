import dgram from 'node:dgram'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import osc from 'osc'
import type { WingModel } from '../../src/models/types.ts'

// The source's parameter properties and .js import specifiers don't run under Node's type stripping, so this loads the
// build. A computed specifier keeps typecheck from needing dist/.
const dist = '../../dist/'
const { consolePortDefault, loadedVariableGroups } = (await import(
	`${dist}config.js`
)) as typeof import('../../src/config.ts')
const { getDeskModel } = (await import(`${dist}models/index.js`)) as typeof import('../../src/models/index.ts')
const { getAllVariables, variablePaths } = (await import(
	`${dist}variables/index.js`
)) as typeof import('../../src/variables/index.ts')

interface RunResult {
	chunk: number
	wait: number
	sent: number
	missing: number
	unanswerable: number
	durationMs: number
	clientDrops: number | undefined
}

const host = process.env.WING_HOST ?? ''
const model = process.env.WING_MODEL as WingModel | undefined
const chunks = numberList(process.env.CHUNKS ?? '50,100,200,500,1000,2000')
const waits = numberList(process.env.WAITS ?? '0,20,50,100,250')
const customGrid = process.env.CHUNKS !== undefined || process.env.WAITS !== undefined
const defaultGridMaxMs = 10_000
const receiveBuffer = process.env.WING_RCVBUF ? Number(process.env.WING_RCVBUF) : undefined
const consolePort = process.env.WING_PORT ? Number(process.env.WING_PORT) : consolePortDefault
const quietMs = 2000
const silentConsoleMs = 10_000

function numberList(text: string): number[] {
	return text.split(',').map((n) => {
		const value = Number(n.trim())
		if (!Number.isFinite(value) || value < 0) throw new Error(`not a number list: ${text}`)
		return value
	})
}

const sleep = async (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

const encode = (address: string): Buffer => Buffer.from(osc.writePacket({ address, args: [] }))

/** Counts the drops of every UDP socket on the host, not only ours; undefined where the counter is unknown. */
function osReceiveBufferDrops(): number | undefined {
	try {
		if (process.platform === 'darwin') {
			const stats = execFileSync('netstat', ['-s', '-p', 'udp']).toString()
			return Number(/(\d+) dropped due to full socket buffers/.exec(stats)?.[1])
		}
		if (process.platform === 'linux') {
			const lines = readFileSync('/proc/net/snmp', 'utf8')
				.split('\n')
				.filter((l) => l.startsWith('Udp:'))
			const [names, values] = lines.map((l) => l.split(/\s+/))
			return Number(values[names.indexOf('RcvbufErrors')])
		}
	} catch {
		return undefined
	}
	return undefined
}

class GetSocket {
	readonly answered = new Set<string>()
	lastReplyAt = 0

	private readonly socket: dgram.Socket

	private constructor(socket: dgram.Socket) {
		this.socket = socket
		socket.on('message', (datagram) => {
			this.lastReplyAt = performance.now()
			try {
				this.answered.add((osc.readPacket(datagram, {}) as { address: string }).address)
			} catch {
				// A datagram that is not OSC still counts as traffic, not as an answer.
			}
		})
	}

	static async open(): Promise<GetSocket> {
		const socket = dgram.createSocket({ type: 'udp4', recvBufferSize: receiveBuffer })
		await new Promise<void>((resolve) => socket.bind(0, resolve))
		return new GetSocket(socket)
	}

	get receiveBufferSize(): number {
		return this.socket.getRecvBufferSize()
	}

	get(address: string): void {
		this.socket.send(encode(address), consolePort, host)
	}

	async quiet(since: number): Promise<void> {
		while (performance.now() - Math.max(this.lastReplyAt, since) < quietMs) await sleep(100)
	}

	close(): void {
		this.socket.close()
	}
}

async function sendChunked(socket: GetSocket, paths: string[], chunk: number, wait: number): Promise<number> {
	const sends: Promise<void>[] = []
	for (let n = 0; n * chunk < paths.length; n++) {
		const slice = paths.slice(n * chunk, (n + 1) * chunk)
		sends.push(sleep(n * wait).then(() => slice.forEach((path) => socket.get(path))))
	}
	await Promise.all(sends)
	return performance.now()
}

/** Asks again one at a time, to tell a dropped Get from a path the console never answers. */
async function stillUnanswered(socket: GetSocket, paths: string[]): Promise<string[]> {
	let left = paths.filter((path) => !socket.answered.has(path))
	for (let pass = 0; pass < 2 && left.length > 0; pass++) {
		for (const path of left) {
			socket.get(path)
			await sleep(5)
		}
		await socket.quiet(performance.now())
		left = left.filter((path) => !socket.answered.has(path))
	}
	return left
}

async function measure(paths: string[], chunk: number, wait: number): Promise<RunResult> {
	const socket = await GetSocket.open()
	try {
		const dropsBefore = osReceiveBufferDrops()
		const start = performance.now()
		const sentAt = await sendChunked(socket, paths, chunk, wait)
		while (socket.answered.size === 0 && performance.now() - sentAt < silentConsoleMs) await sleep(100)
		if (socket.answered.size === 0) throw new Error(`no answer from ${host} within ${silentConsoleMs / 1000} s`)
		await socket.quiet(sentAt)
		const durationMs = Math.max(socket.lastReplyAt, sentAt) - start
		const dropsAfter = osReceiveBufferDrops()
		const missingFirstTime = paths.filter((path) => !socket.answered.has(path)).length
		const unanswerable = (await stillUnanswered(socket, paths)).length
		return {
			chunk,
			wait,
			sent: paths.length,
			missing: missingFirstTime - unanswerable,
			unanswerable,
			durationMs,
			clientDrops: dropsBefore === undefined || dropsAfter === undefined ? undefined : dropsAfter - dropsBefore,
		}
	} finally {
		socket.close()
	}
}

function markdownTable(results: RunResult[]): string {
	const rows = results.map((r) =>
		[r.chunk, r.wait, r.missing, (r.durationMs / 1000).toFixed(1), r.clientDrops ?? '?'].join(' | '),
	)
	return [
		'| Chunk | Wait (ms) | Missing | Duration (s) | Client buffer drops |',
		'| ---: | ---: | ---: | ---: | ---: |',
		...rows.map((row) => `| ${row} |`),
	].join('\n')
}

async function main(): Promise<void> {
	if (!host) throw new Error('set WING_HOST to the console address')
	const paths = variablePaths(getAllVariables(getDeskModel(model), loadedVariableGroups({})))
	const socket = await GetSocket.open()
	const bufferSize = socket.receiveBufferSize
	socket.close()
	console.log(`${paths.length} prefetch Gets to ${host}, receive buffer ${bufferSize} bytes`)

	const results: RunResult[] = []
	for (const chunk of chunks) {
		for (const wait of waits) {
			if (!customGrid && (Math.ceil(paths.length / chunk) - 1) * wait > defaultGridMaxMs) continue
			const result = await measure(paths, chunk, wait)
			results.push(result)
			console.log(
				`chunk ${chunk}, wait ${wait} ms: ${result.missing} missing, ${(result.durationMs / 1000).toFixed(1)} s, client drops ${result.clientDrops ?? '?'}`,
			)
		}
	}

	const unanswerable = Math.max(...results.map((r) => r.unanswerable))
	console.log(`\n${markdownTable(results)}\n`)
	console.log(
		`${paths.length} Gets per run. Missing: no answer in the run, but answered when asked again one at a time. ` +
			`${unanswerable} paths never answered and are left out. Client buffer drops: the OS counter for all UDP sockets on this host.`,
	)
}

main().catch((error: unknown) => {
	console.error(`prefetch-grid failed: ${error instanceof Error ? error.message : String(error)}`)
	process.exitCode = 1
})
