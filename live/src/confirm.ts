import { createInterface } from 'node:readline'

export const OUTPUTS_WARNING = `WARNING: this run switches solo, talkback and monitor levels and starts USB and card playback.
Disconnect or mute every output first: speakers, headphones, in-ears and recorders.`

/**
 * Prints the outputs warning and, unless `yes`, waits for Enter; Ctrl-C quits as usual.
 * @throws When there is no terminal to confirm on and `yes` is not set.
 */
export async function confirmOutputsOff(io: {
	yes: boolean
	input: NodeJS.ReadableStream & { isTTY?: boolean }
	output: NodeJS.WritableStream
}): Promise<void> {
	if (!io.yes && !io.input.isTTY) {
		throw new Error(`${OUTPUTS_WARNING}\nNo terminal to confirm on: pass --yes once the outputs are off.`)
	}
	io.output.write(`${OUTPUTS_WARNING}\n`)
	if (io.yes) return
	const prompt = createInterface({ input: io.input, output: io.output })
	try {
		await new Promise<void>((resolve, reject) => {
			// Without a listener, readline only pauses on Ctrl-C.
			prompt.on('SIGINT', () => reject(new Error('Aborted; nothing was changed.')))
			prompt.question('Press Enter to start, Ctrl-C to abort. ', () => resolve())
		})
	} finally {
		prompt.close()
	}
}
