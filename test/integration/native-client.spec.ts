import { afterEach, beforeEach, expect, it } from 'vitest'
import { startEmulator, type Emulator } from '../../emulator/src/index.ts'
import { NativeClient } from '../console/native-client.ts'

let emulator: Emulator
let client: NativeClient

beforeEach(async () => {
	emulator = await startEmulator()
	client = await NativeClient.open('127.0.0.1', emulator.nativePort)
})

afterEach(async () => {
	client.close()
	await emulator.stop()
})

const ascii = (path: string): string => emulator.get(path).ascii

it('sets a number as a float in units', async () => {
	await client.set('/ch/40/fdr', -12.5)

	await expect.poll(() => ascii('/ch/40/fdr')).toBe('-12.5')
})

it('sets the text of an int, an enum and a string', async () => {
	await client.set('/ch/40/mute', '1')
	await client.set('/ch/40/eq/mdl', 'PULSAR')
	await client.set('/ch/40/name', 'Native')

	await expect
		.poll(() => [ascii('/ch/40/mute'), ascii('/ch/40/eq/mdl'), ascii('/ch/40/name')])
		.toEqual(['1', 'PULSAR', 'Native'])
})

it('sets -oo on a fader', async () => {
	emulator.edit('/dca/16/fdr', '0')

	await client.set('/dca/16/fdr', '-oo')

	await expect.poll(() => ascii('/dca/16/fdr')).toBe('-oo')
})

it('sets a leaf that a model change just added', async () => {
	emulator.edit('/fx/4/mdl', 'NONE')
	await client.set('/fx/4/mdl', 'ST-DL')
	await expect.poll(() => ascii('/fx/4/mdl')).toBe('ST-DL')

	await client.set('/fx/4/time', 400)

	await expect.poll(() => Number(ascii('/fx/4/time'))).toBe(400)
})

it('keeps the order of sets it was not awaited for', async () => {
	for (const db of [-30, -20, -5]) void client.set('/ch/40/fdr', db)

	await client.set('/ch/40/mute', '1')

	await expect.poll(() => Number(ascii('/ch/40/fdr'))).toBe(-5)
})

it('rejects a path the console does not have', async () => {
	await expect(client.set('/ch/41/fdr', 0)).rejects.toThrow('/ch/41/fdr')
})
