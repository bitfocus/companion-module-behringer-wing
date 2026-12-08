import dgram from 'node:dgram'
import net from 'node:net'
import type osc from 'osc'
import type { MessageLog, Problem } from './log.ts'
import {
	createMeterRequestParser,
	resolveCollection,
	type MeterRef,
	type MeterRequestParser,
	type MeterStore,
} from './meters.ts'
import {
	changeEvent,
	createEngineParser,
	createEngineSession,
	createNodeIds,
	ENGINE_CHANNEL,
	type EngineParser,
	type EngineSession,
	type EngineTree,
} from './native-engine.ts'
import { createNativeDecoder, encodeNative, METER_CHANNEL } from './native.ts'
import { NATIVE_NODE_IDS, NATIVE_PROBE } from '../../src/native/node-ids.ts'
import { peerLabel, type Peer } from './transport.ts'

/** WRP's value; a WING Compact on FW 3.1.1 kept sending for about 7 s. */
export const METER_LIFETIME_MS = 5_000
/** WRP's value; a WING Compact on FW 3.1.1 closed an idle connection after about 15 s. */
export const NATIVE_IDLE_MS = 10_000
/** A WING Compact on FW 3.1.1 sends a meter packet every 50 ms. */
export const METER_INTERVAL_MS = 50
const MAX_CONNECTIONS = 16

export interface MeterReport {
	/** `ip:port` of the TCP connection that asked. */
	peer: string
	/** The UDP port the client declared; packets wait for it. */
	udpPort?: number
	id: number
	/** How many meters each packet carries. */
	meters: number
	/** Milliseconds since the epoch of the last request or renewal. */
	renewedAt: number
}

/**
 * - `none`: normal service
 * - `mute`: connections and requests work, but no meter packet goes out
 * - `refuse`: every connection is closed and new ones are refused, as by a console that is off
 */
export type MeterFault = 'none' | 'mute' | 'refuse'

export interface NativeServer {
	port: number
	reports(): MeterReport[]
	/** While on, accepted connections are closed at once, as by a console that is starting up. */
	booting(on: boolean): void
	/** Closes every open connection, which drops their reports. */
	disconnectAll(): void
	clients(): number
	/**
	 * Sends a change to every open connection, as the console does without any subscription, except to `setter`, the
	 * connection whose own set made the change.
	 */
	push(path: string, value: osc.MetaArgument, setter?: NativeSetter): void
	fault(fault: MeterFault): Promise<void>
	close(): Promise<void>
}

/** The connection a native set came from. */
export type NativeSetter = object

export interface NativeServerOptions {
	host: string
	/** 0 picks a free port. */
	port: number
	meters: MeterStore
	/** The tree that engine-channel navigation and definition requests see. */
	tree: EngineTree
	values: {
		read(path: string): osc.MetaArgument | undefined
		set(path: string, value: osc.MetaArgument, setter: NativeSetter): Problem | undefined
	}
	log: MessageLog
	/** True while the Emulator sends nothing at all. */
	silenced(): boolean
}

interface Report {
	meters: MeterRef[]
	renewedAt: number
	expiry?: ReturnType<typeof setTimeout>
}

interface Connection {
	socket: net.Socket
	peer: Peer
	udpPort?: number
	/** The report id that the next collection or renewal applies to. */
	id?: number
	reports: Map<number, Report>
	idle?: ReturnType<typeof setTimeout>
}

/**
 * Serves the native protocol: on the meter channel a TCP listener for requests and a UDP socket that streams the
 * reports, on the engine channel node navigation, definitions and change events. Other channels are logged and
 * ignored. Rejects if the TCP or UDP socket cannot bind.
 */
export async function openNativeServer(options: NativeServerOptions): Promise<NativeServer> {
	const { host, meters, log } = options
	const connections = new Set<Connection>()
	const ids = createNodeIds(new Map([...NATIVE_NODE_IDS, [NATIVE_PROBE.path, NATIVE_PROBE.id]]))
	let ticker: ReturnType<typeof setInterval> | undefined
	let fault: MeterFault = 'none'
	let isBooting = false

	const udp = dgram.createSocket('udp4')
	await new Promise<void>((resolve, reject) => {
		udp.once('error', reject)
		udp.bind(0, host, () => {
			udp.off('error', reject)
			resolve()
		})
	})
	// A packet to a client that went away must not end the Emulator.
	udp.on('error', () => undefined)

	const note = (
		direction: 'in' | 'out',
		connection: Connection,
		address: string,
		args: osc.MetaArgument[] = [],
		problem?: Problem,
	): void => {
		log.add({
			direction,
			peer: peerLabel(connection.peer),
			address,
			args,
			...(problem && { problem }),
		})
	}

	const tick = (): void => {
		if (options.silenced() || fault === 'mute') return
		for (const connection of connections) {
			if (connection.udpPort === undefined) continue
			for (const [id, report] of connection.reports) {
				udp.send(meters.packet(id, report.meters), connection.udpPort, connection.peer.address)
			}
		}
	}

	/** Runs the ticker only while some report is live, so an idle Emulator has no timer firing 50 times a second. */
	const updateTicker = (): void => {
		const live = [...connections].some((connection) => connection.reports.size > 0)
		if (live && !ticker) ticker = setInterval(tick, METER_INTERVAL_MS)
		if (!live && ticker) {
			clearInterval(ticker)
			ticker = undefined
		}
	}

	const dropReport = (connection: Connection, id: number): void => {
		const report = connection.reports.get(id)
		if (!report) return
		clearTimeout(report.expiry)
		connection.reports.delete(id)
		updateTicker()
	}

	const renew = (connection: Connection, id: number, report: Report): void => {
		clearTimeout(report.expiry)
		report.renewedAt = Date.now()
		report.expiry = setTimeout(() => {
			dropReport(connection, id)
			note('out', connection, 'meters:expire', [{ type: 'i', value: id }])
		}, METER_LIFETIME_MS)
	}

	const handle = (connection: Connection, data: Buffer, parser: MeterRequestParser): void => {
		for (const request of parser.push(data)) {
			switch (request.kind) {
				case 'port':
					connection.udpPort = request.port
					note('in', connection, 'meters:port', [{ type: 'i', value: request.port }])
					break
				case 'id': {
					connection.id = request.id
					const report = connection.reports.get(request.id)
					if (report) renew(connection, request.id, report)
					// A new id usually precedes its collection, which the request line logs.
					note('in', connection, report ? 'meters:renew' : 'meters:id', [{ type: 'i', value: request.id }])
					break
				}
				case 'collection': {
					const { answered, summary, ignored } = resolveCollection(request.meters)
					const id = connection.id
					if (id === undefined) {
						note('in', connection, 'meters:request', [{ type: 's', value: summary }], 'ignored')
						break
					}
					dropReport(connection, id)
					if (answered.length > 0) {
						const report: Report = { meters: answered, renewedAt: 0 }
						connection.reports.set(id, report)
						renew(connection, id, report)
						updateTicker()
					}
					note(
						'in',
						connection,
						'meters:request',
						[
							{ type: 'i', value: id },
							{ type: 's', value: summary },
						],
						ignored ? 'ignored' : undefined,
					)
					break
				}
				case 'unknown':
					note('in', connection, 'meters:token', [{ type: 'i', value: request.byte }], 'unknown')
					break
			}
		}
	}

	const handleEngine = (connection: Connection, data: Buffer, parser: EngineParser, session: EngineSession): void => {
		for (const token of parser.push(data)) {
			const { reply, note: entry } = session.handle(token)
			if (entry) note('in', connection, entry.address, entry.args, entry.problem)
			if (reply && !options.silenced()) connection.socket.write(encodeNative(ENGINE_CHANNEL, reply))
		}
	}

	const accept = (socket: net.Socket): void => {
		const peer = { address: socket.remoteAddress ?? '', port: socket.remotePort ?? 0 }
		if (isBooting || fault === 'refuse') {
			socket.destroy()
			return
		}
		// Without this, Nagle holds a small change event behind an unacknowledged reply until the client's delayed ACK,
		// about 40 ms on Linux.
		socket.setNoDelay(true)
		const connection: Connection = { socket, peer, reports: new Map() }
		connections.add(connection)
		note('in', connection, 'meters:connect')

		const decoder = createNativeDecoder()
		const parser = createMeterRequestParser()
		const engineParser = createEngineParser()
		const engine = createEngineSession(options.tree, ids, {
			read: (path) => options.values.read(path),
			set: (path, value) => options.values.set(path, value, connection),
		})
		const resetIdle = (): void => {
			clearTimeout(connection.idle)
			connection.idle = setTimeout(() => socket.destroy(), NATIVE_IDLE_MS)
		}
		resetIdle()

		socket.on('data', (chunk: Buffer) => {
			resetIdle()
			for (const { channel, data } of decoder.push(chunk)) {
				if (channel === METER_CHANNEL) {
					handle(connection, data, parser)
				} else if (channel === ENGINE_CHANNEL) {
					handleEngine(connection, data, engineParser, engine)
				} else {
					log.add({
						direction: 'in',
						peer: peerLabel(peer),
						address: 'native:data',
						args: [
							{ type: 'i', value: channel },
							{ type: 'b', value: data },
						],
						problem: 'ignored',
					})
				}
			}
		})
		socket.on('error', () => undefined)
		socket.on('close', () => {
			clearTimeout(connection.idle)
			for (const id of [...connection.reports.keys()]) dropReport(connection, id)
			connections.delete(connection)
			note('in', connection, 'meters:close')
		})
	}

	const server = net.createServer(accept)
	server.maxConnections = MAX_CONNECTIONS
	const listen = async (port: number): Promise<void> =>
		new Promise<void>((resolve, reject) => {
			server.once('error', reject)
			server.listen(port, host, () => {
				server.off('error', reject)
				resolve()
			})
		})
	try {
		await listen(options.port)
	} catch (error) {
		udp.close()
		throw error
	}
	const port = (server.address() as net.AddressInfo).port

	const disconnectAll = (): void => {
		for (const connection of connections) connection.socket.destroy()
	}

	return {
		port,
		reports: () =>
			[...connections].flatMap((connection) =>
				[...connection.reports].map(([id, report]) => ({
					peer: peerLabel(connection.peer),
					...(connection.udpPort !== undefined && { udpPort: connection.udpPort }),
					id,
					meters: report.meters.length,
					renewedAt: report.renewedAt,
				})),
			),
		booting: (on) => {
			isBooting = on
		},
		disconnectAll,
		clients: () => connections.size,
		push: (path, value, setter) => {
			if (options.silenced() || connections.size === 0) return
			const data = encodeNative(ENGINE_CHANNEL, changeEvent(ids.idOf(path), value))
			for (const connection of connections) {
				if (connection === setter) continue
				connection.socket.write(data)
				note('out', connection, 'native:event', [{ type: 's', value: path }, value])
			}
		},
		fault: async (next) => {
			const wasRefusing = fault === 'refuse'
			fault = next
			if (next === 'refuse' && !wasRefusing) {
				disconnectAll()
				server.close()
			} else if (next !== 'refuse' && wasRefusing) {
				await listen(port)
			}
		},
		close: async () => {
			clearInterval(ticker)
			ticker = undefined
			disconnectAll()
			await Promise.all([
				new Promise<void>((resolve) => (server.listening ? server.close(() => resolve()) : resolve())),
				new Promise<void>((resolve) => udp.close(() => resolve())),
			])
		},
	}
}
