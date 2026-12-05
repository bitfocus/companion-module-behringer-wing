import { PassThrough } from 'node:stream'
import { describe, expect, it } from 'vitest'
import { confirmOutputsOff } from '../src/confirm.ts'

const terminal = (
	isTTY: boolean,
): { input: PassThrough & { isTTY?: boolean }; output: PassThrough; text: () => string } => {
	const input = Object.assign(new PassThrough(), { isTTY })
	const output = new PassThrough()
	let written = ''
	output.on('data', (chunk) => (written += String(chunk)))
	return { input, output, text: () => written }
}

describe('confirmOutputsOff', () => {
	it('warns about the outputs and waits for Enter', async () => {
		const io = terminal(true)
		let confirmed = false
		const waiting = confirmOutputsOff({ yes: false, ...io }).then(() => (confirmed = true))
		await new Promise((resolve) => setTimeout(resolve, 20))
		expect(confirmed).toBe(false)
		expect(io.text()).toMatch(/speakers, headphones, in-ears/)
		expect(io.text()).toMatch(/Enter/)
		io.input.write('\n')
		await waiting
		expect(confirmed).toBe(true)
	})

	it('warns but does not wait with --yes', async () => {
		const io = terminal(false)
		await confirmOutputsOff({ yes: true, ...io })
		expect(io.text()).toMatch(/solo, talkback/)
	})

	it('refuses without a terminal to confirm on and without --yes', async () => {
		await expect(confirmOutputsOff({ yes: false, ...terminal(false) })).rejects.toThrow(/--yes/)
	})
})
