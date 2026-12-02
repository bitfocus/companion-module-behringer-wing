/** Meter requests on the native meter channel, the levels the Emulator reports, and the packets that carry them. */

/** The strips a tester sets levels on, named as in OSC paths. `mon` and `rta` have only index 1. */
export type MeterStrip = 'ch' | 'aux' | 'bus' | 'main' | 'mtx' | 'dca' | 'fx' | 'mon' | 'rta'

/** The highest index of each strip, as the meter request tokens allow it. */
export const METER_STRIPS: Record<MeterStrip, number> = {
	ch: 40,
	aux: 8,
	bus: 16,
	main: 4,
	mtx: 8,
	dca: 8,
	fx: 16,
	mon: 1,
	rta: 1,
}

const STRIP_V1 = ['inputLeft', 'inputRight', 'outputLeft', 'outputRight', 'gateKey', 'gateGain', 'dynKey', 'dynGain']
const STRIP_V2 = [
	'inputLeft',
	'inputRight',
	'outputLeft',
	'outputRight',
	'gateKey',
	'gateGain',
	'gateLed',
	'dynKey',
	'dynGain',
	'dynState',
	'automixGain',
]
const DCA = ['preLeft', 'preRight', 'postLeft', 'postRight']
const FX = ['inputLeft', 'inputRight', 'outputLeft', 'outputRight', ...numbered('state', 6)]
const MONITOR = ['soloLeft', 'soloRight', 'mon1Left', 'mon1Right', 'mon2Left', 'mon2Right']
const RTA = numbered('rta', 120)

interface MeterType {
	/** As the log shows it. */
	label: string
	/** Undefined for the types the Emulator cannot answer. */
	strip?: MeterStrip
	/** The word names in packet order. */
	words: readonly string[]
	/** False for the types whose token stands alone and adds one meter. */
	indexed: boolean
}

const indexed = (label: string, strip: MeterStrip | undefined, words: readonly string[]): MeterType => ({
	label,
	strip,
	words,
	indexed: true,
})

/** The source and output device types have per-device group sizes the protocol does not list, so they get no answer. */
const METER_TYPES: ReadonlyMap<number, MeterType> = new Map([
	[0xa0, indexed('ch', 'ch', STRIP_V1)],
	[0xa1, indexed('aux', 'aux', STRIP_V1)],
	[0xa2, indexed('bus', 'bus', STRIP_V1)],
	[0xa3, indexed('main', 'main', STRIP_V1)],
	[0xa4, indexed('mtx', 'mtx', STRIP_V1)],
	[0xa5, indexed('dca', 'dca', DCA)],
	[0xa6, indexed('fx', 'fx', FX)],
	[0xa7, indexed('source', undefined, [])],
	[0xa8, indexed('output', undefined, [])],
	[0xa9, { label: 'mon', strip: 'mon', words: MONITOR, indexed: false }],
	[0xaa, { label: 'rta', strip: 'rta', words: RTA, indexed: false }],
	[0xab, indexed('chV2', 'ch', STRIP_V2)],
	[0xac, indexed('auxV2', 'aux', STRIP_V2)],
	[0xad, indexed('busV2', 'bus', STRIP_V2)],
	[0xae, indexed('mainV2', 'main', STRIP_V2)],
	[0xaf, indexed('mtxV2', 'mtx', STRIP_V2)],
])

/** One requested meter: a type token and its 0-based index (0 for the types without one). */
export interface MeterRef {
	token: number
	index: number
}

export type MeterRequest =
	| { kind: 'port'; port: number }
	| { kind: 'id'; id: number }
	| { kind: 'collection'; meters: MeterRef[] }
	| { kind: 'unknown'; byte: number }

const TOKEN_PORT = 0xd3
const TOKEN_ID = 0xd4
const TOKEN_START = 0xdc
const TOKEN_END = 0xde
const MAX_INDEX = 0x7f

export interface MeterRequestParser {
	/** Parses unescaped meter-channel bytes; a token split across calls completes on a later one. */
	push(data: Uint8Array): MeterRequest[]
}

export function createMeterRequestParser(): MeterRequestParser {
	/** The token whose argument bytes are being read. */
	let pending: { token: number; need: number; bytes: number[] } | undefined
	let collection: MeterRef[] | undefined
	let type: number | undefined

	return {
		push: (data) => {
			const out: MeterRequest[] = []
			for (const byte of data) {
				if (pending) {
					pending.bytes.push(byte)
					if (pending.bytes.length < pending.need) continue
					const value = Buffer.from(pending.bytes)
					out.push(
						pending.token === TOKEN_PORT
							? { kind: 'port', port: value.readUInt16BE(0) }
							: { kind: 'id', id: value.readUInt32BE(0) },
					)
					pending = undefined
				} else if (collection) {
					const meterType = METER_TYPES.get(byte)
					if (byte === TOKEN_END) {
						out.push({ kind: 'collection', meters: collection })
						collection = undefined
					} else if (meterType) {
						type = byte
						if (!meterType.indexed) collection.push({ token: byte, index: 0 })
					} else if (byte <= MAX_INDEX && type !== undefined && METER_TYPES.get(type)?.indexed) {
						collection.push({ token: type, index: byte })
					} else {
						out.push({ kind: 'unknown', byte })
					}
				} else if (byte === TOKEN_PORT) {
					pending = { token: byte, need: 2, bytes: [] }
				} else if (byte === TOKEN_ID) {
					pending = { token: byte, need: 4, bytes: [] }
				} else if (byte === TOKEN_START) {
					collection = []
					type = undefined
				} else {
					out.push({ kind: 'unknown', byte })
				}
			}
			return out
		},
	}
}

/** The meters of a request that the Emulator answers, and a summary for the log such as `chV2 1-40, fx 5`. */
export function resolveCollection(meters: MeterRef[]): { answered: MeterRef[]; summary: string; ignored: boolean } {
	const answered = meters.filter(({ token, index }) => {
		const meterType = METER_TYPES.get(token)
		return meterType?.strip !== undefined && index < METER_STRIPS[meterType.strip]
	})
	const groups: { label: string; numbers: number[] }[] = []
	for (const { token, index } of meters) {
		const label = METER_TYPES.get(token)?.label ?? 'unknown'
		const last = groups.at(-1)
		if (last?.label === label) last.numbers.push(index + 1)
		else groups.push({ label, numbers: [index + 1] })
	}
	const summary = groups
		.map(({ label, numbers }) => (label === 'mon' || label === 'rta' ? label : `${label} ${ranges(numbers)}`))
		.join(', ')
	return { answered, summary, ignored: answered.length < meters.length }
}

/** Words that sit at silence until a tester sets them, as the other words sit at 0. */
const SILENCE = -32768
const isLevel = (word: string): boolean =>
	word.endsWith('Left') || word.endsWith('Right') || word.endsWith('Key') || word.startsWith('rta')

export interface MeterStore {
	/**
	 * Sets one strip's meters. A number is a level in dB for every level word (inputs and outputs, DCA pre and post,
	 * monitor buses, RTA bands); an object sets named words: dB for levels and gains, 0 or 1 for `gateLed` and
	 * `dynState`, gain reduction in dB for the fx `state` words. `-Infinity` is silence. Throws on an unknown strip,
	 * index or word.
	 */
	set(strip: MeterStrip, index: number, values: number | Record<string, number>): void
	/** While on, every level that is not silent drops by up to 3 dB at random in each packet. */
	noise(on: boolean): void
	/** Every word back to silence or 0. */
	reset(): void
	/** `<id><words>` for one report, with the words in request order. */
	packet(id: number, meters: MeterRef[]): Buffer
}

export function createMeterStore(random = Math.random): MeterStore {
	const values = new Map<string, Map<string, number>>()
	let noisy = false

	const wordsOf = (strip: MeterStrip): readonly string[] => {
		const names = new Set<string>()
		for (const meterType of METER_TYPES.values()) {
			if (meterType.strip === strip) meterType.words.forEach((word) => names.add(word))
		}
		return [...names]
	}

	const read = (strip: MeterStrip, index: number, word: string): number =>
		values.get(`${strip}/${index}`)?.get(word) ?? (isLevel(word) ? SILENCE : 0)

	return {
		set: (strip, index, input) => {
			const count = METER_STRIPS[strip] as number | undefined
			if (count === undefined) throw new Error(`Unknown meter strip ${strip}`)
			if (!Number.isInteger(index) || index < 1 || index > count) {
				throw new Error(`${strip} meters go from 1 to ${count}`)
			}
			const words = wordsOf(strip)
			const entries =
				typeof input === 'number'
					? words.filter((word) => isLevel(word) && !word.endsWith('Key')).map((word) => [word, input] as const)
					: Object.entries(input)
			const key = `${strip}/${index}`
			const stored = values.get(key) ?? new Map<string, number>()
			for (const [word, value] of entries) {
				if (!words.includes(word)) throw new Error(`${strip} has no meter ${word}; it has ${words.join(', ')}`)
				if (Number.isNaN(value)) throw new Error(`${word} needs a number`)
				stored.set(word, encodeWord(word, value))
			}
			values.set(key, stored)
		},
		noise: (on) => {
			noisy = on
		},
		reset: () => {
			values.clear()
		},
		packet: (id, meters) => {
			const words = meters.flatMap(({ token, index }) => {
				const meterType = METER_TYPES.get(token)
				if (!meterType?.strip) return []
				const strip = meterType.strip
				return meterType.words.map((word) => {
					const value = read(strip, index + 1, word)
					return noisy && isLevel(word) && value > SILENCE ? clampWord(value - Math.round(random() * 3 * 256)) : value
				})
			})
			const buffer = Buffer.alloc(4 + words.length * 2)
			buffer.writeUInt32BE(id >>> 0, 0)
			words.forEach((word, i) => buffer.writeInt16BE(word, 4 + i * 2))
			return buffer
		},
	}
}

/** A word's value as sent: most are in 1/256 dB, the LED and state flags as is, fx band reduction in 6/2048 dB. */
function encodeWord(word: string, value: number): number {
	if (word === 'gateLed' || word === 'dynState') return clampWord(Math.round(value))
	if (word.startsWith('state')) return clampWord(Math.round((value * 2048) / 6))
	return clampWord(Math.round(value * 256))
}

function clampWord(value: number): number {
	return Math.min(32767, Math.max(SILENCE, value))
}

function numbered(prefix: string, count: number): string[] {
	return Array.from({ length: count }, (_, i) => `${prefix}${i + 1}`)
}

/** `1,2,9` as `1-2,9`, keeping request order. */
function ranges(numbers: number[]): string {
	const parts: string[] = []
	let start = numbers[0]
	let end = start
	for (const n of [...numbers.slice(1), Number.NaN]) {
		if (n === end + 1) {
			end = n
			continue
		}
		parts.push(start === end ? String(start) : `${start}-${end}`)
		start = n
		end = n
	}
	return parts.join(',')
}
