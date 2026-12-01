import dgram from 'node:dgram'
import osc from 'osc'

export interface Peer {
	address: string
	port: number
}

export function samePeer(a: Peer, b: Peer): boolean {
	return a.address === b.address && a.port === b.port
}

/** `ip:port`, as the log and status show a peer. */
export function peerLabel(peer: Peer): string {
	return `${peer.address}:${peer.port}`
}

export interface Message {
	address: string
	args: osc.MetaArgument[]
}

export interface Transport {
	port: number
	send(peer: Peer, message: Message): void
	close(): Promise<void>
}

/** Smallest receive buffer the Emulator asks the OS for, which may cap it. */
const MIN_RECEIVE_BUFFER_BYTES = 768 * 1024

/** Binds a UDP socket and hands every datagram from a client to `onPacket`. */
export async function openTransport(
	host: string,
	port: number,
	onPacket: (data: Buffer, peer: Peer) => void,
): Promise<Transport> {
	const socket = dgram.createSocket('udp4')
	socket.on('message', (data, rinfo) => onPacket(data, { address: rinfo.address, port: rinfo.port }))
	await new Promise<void>((resolve, reject) => {
		socket.once('error', reject)
		socket.bind(port, host, () => {
			socket.off('error', reject)
			resolve()
		})
	})
	// In tests the module's startup burst arrives before the Emulator can read any of it, because both share
	// one event loop. Linux's default buffer drops the burst's tail, which holds the Liveness probe and the first
	// Subscription request. Only raise it: a buffer larger than macOS's default makes loopback sends slow.
	if (socket.getRecvBufferSize() < MIN_RECEIVE_BUFFER_BYTES) socket.setRecvBufferSize(MIN_RECEIVE_BUFFER_BYTES)

	return {
		port: socket.address().port,
		send: (peer, message) => {
			socket.send(osc.writePacket(message, { metadata: true }), peer.port, peer.address)
		},
		close: async () => new Promise<void>((resolve) => socket.close(() => resolve())),
	}
}

/**
 * Decodes one OSC message, also accepting the tagless form the console takes from clients.
 * Returns undefined for anything else.
 */
export function decodeMessage(data: Buffer): Message | undefined {
	try {
		const packet = osc.readPacket(data, { metadata: true }) as Partial<Message>
		if (typeof packet.address !== 'string') return undefined
		return { address: packet.address, args: Array.isArray(packet.args) ? packet.args : [] }
	} catch {
		const end = data.indexOf(0)
		if (end <= 0 || data[0] !== 0x2f || Math.ceil((end + 1) / 4) * 4 !== data.length) return undefined
		return { address: data.toString('ascii', 0, end), args: [] }
	}
}
