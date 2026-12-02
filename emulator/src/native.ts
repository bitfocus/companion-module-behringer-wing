/** The WING native protocol's framing over TCP: `0xdf` escapes, and `0xdf 0xd<n>` selects channel n. */

const ESCAPE = 0xdf
/** After an escape, stands for a literal `0xdf`. */
const LITERAL_ESCAPE = ESCAPE - 1
const CHANNEL_BASE = 0xd0
const CHANNEL_COUNT = 14

/** The channel that carries meter requests. */
export const METER_CHANNEL = 3

export interface ChannelData {
	channel: number
	data: Buffer
}

export interface NativeDecoder {
	/**
	 * Unescapes one TCP chunk and returns its bytes grouped by the channel they were sent on. An escape split across
	 * chunks is carried over. Bytes before the first channel selection are dropped, as the console drops them.
	 */
	push(chunk: Uint8Array): ChannelData[]
}

/** Follows the console's receive routine byte for byte, including its handling of `0xdf 0xdf`. */
export function createNativeDecoder(): NativeDecoder {
	let escaped = false
	let channel = -1

	return {
		push: (chunk) => {
			const out: ChannelData[] = []
			let run: number[] = []
			const flush = (): void => {
				if (run.length > 0) out.push({ channel, data: Buffer.from(run) })
				run = []
			}
			const emit = (byte: number): void => {
				if (channel >= 0) run.push(byte)
			}

			for (const received of chunk) {
				if (received === ESCAPE && !escaped) {
					escaped = true
					continue
				}
				let byte = received
				if (escaped && byte !== ESCAPE) {
					escaped = false
					if (byte === LITERAL_ESCAPE) {
						byte = ESCAPE
					} else if (byte >= CHANNEL_BASE && byte < CHANNEL_BASE + CHANNEL_COUNT) {
						flush()
						channel = byte - CHANNEL_BASE
						continue
					} else {
						emit(ESCAPE)
					}
				}
				emit(byte)
			}
			flush()
			return out
		},
	}
}

/** Selects `channel` and escapes `data` as the console's transmit routine does, for a client to write to the socket. */
export function encodeNative(channel: number, data: Uint8Array): Buffer {
	const out = [ESCAPE, CHANNEL_BASE + channel]
	let escaped = false
	for (const byte of data) {
		if (escaped && byte >= CHANNEL_BASE && byte <= CHANNEL_BASE + CHANNEL_COUNT) out.push(LITERAL_ESCAPE)
		escaped = byte === ESCAPE
		out.push(byte)
	}
	if (escaped) out.push(LITERAL_ESCAPE)
	return Buffer.from(out)
}
