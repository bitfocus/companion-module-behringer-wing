import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { InstanceStatus } from '@companion-module/base'
import { startEmulator, type Emulator } from '../../emulator/src/index.ts'
import { connectClient } from '../../emulator/src/__tests__/client.ts'
import { startFakeHost, useIntegrationTimers, type FakeHost } from './fake-host.ts'

let emulator: Emulator
let host: FakeHost

beforeEach(async () => {
	useIntegrationTimers()
	emulator = await startEmulator()
	host = await startFakeHost({ consolePort: emulator.port })
	await host.until(() => host.status.status === InstanceStatus.Ok)
})

afterEach(async () => {
	await host.stop()
	await emulator.stop()
	vi.useRealTimers()
})

const eventsToModule = (address: string): number =>
	emulator.log.filter(
		(entry) =>
			entry.direction === 'out' && entry.peer === 'module' && entry.address === address && entry.args.length === 1,
	).length

it('a console mute turns the placed Mute feedback on', async () => {
	const muted = host.placeFeedback('mute', { sel: '/ch/1', mute: '1' })
	await host.until(() => muted.value === false)

	// The startup prefetch can hold back the module's Subscription until after the feedback's first answer.
	await host.until(() => emulator.log.some((entry) => entry.peer === 'module'))
	const event = emulator.waitFor({ address: '/ch/1/mute', direction: 'out' }, { newOnly: true })
	emulator.edit('/ch/1/mute', '1')

	await host.until(() => muted.value === true)
	await expect(event).resolves.toMatchObject({ peer: 'module', args: [{ type: 'i', value: 1 }] })
})

it('change events keep arriving after 30 s because the module renews the Subscription', async () => {
	const muted = host.placeFeedback('mute', { sel: '/ch/1', mute: '1' })
	await host.until(() => muted.value === false)

	await host.advance(30_000)
	emulator.edit('/ch/1/mute', '1')

	await host.until(() => muted.value === true)
	expect(eventsToModule('/ch/1/mute')).toBe(1)
	expect(emulator.log.filter((entry) => entry.address === '/*S').length).toBeGreaterThanOrEqual(3)
})

it('a DCA or mute group mute turns the Mute feedback on only when it includes them', async () => {
	const own = host.placeFeedback('mute', { sel: '/ch/1', mute: '1' })
	const any = host.placeFeedback('mute', { sel: '/ch/1', mute: '1', include_dca_mgrp: true })
	await host.until(() => own.value === false && any.value === false)

	await host.until(() => emulator.log.some((entry) => entry.peer === 'module'))
	const event = emulator.waitFor({ address: '/ch/1/$mute', direction: 'out' }, { newOnly: true })
	emulator.edit('/ch/1/$mute', '2')

	await host.until(() => any.value === true)
	await expect(event).resolves.toMatchObject({ peer: 'module', args: [{ type: 'i', value: 2 }] })
	expect(own.value).toBe(false)
})

// Another OSC client's Set reaches the Subscription holder only as the $ value, as on a WING Compact with FW 3.1.1 (#285)
it("another OSC client's mute reaches the mute variable and the Mute feedback", async () => {
	const muted = host.placeFeedback('mute', { sel: '/ch/1', mute: '1' })
	await host.until(() => muted.value === false)
	// Lets the startup prefetch finish, so that its reply to Get /ch/1/mute cannot bring the new value instead
	await host.advance(3000)

	const event = emulator.waitFor({ address: '/ch/1/$mute', direction: 'out' }, { newOnly: true })
	const other = await connectClient(emulator.port)
	try {
		other.send('/ch/1/mute', { type: 'i', value: 1 })
		await expect(event).resolves.toMatchObject({ peer: 'module', args: [{ type: 'i', value: 1 }] })
		expect(eventsToModule('/ch/1/mute')).toBe(0)

		await host.until(() => muted.value === true && host.variables['ch1_mute'] === 1)
	} finally {
		await other.close()
	}
})

it('a library change at the console updates the scene choices', async () => {
	await host.until(() => emulator.log.some((entry) => entry.peer === 'module'))
	emulator.edit('/$ctl/lib/$scenes', 'Intro, Verse')

	await host.until(() => host.instance.stateHandler?.state?.namedChoices.scenes.length === 2)
	expect(host.instance.stateHandler?.state?.namedChoices.scenes.map((choice) => choice.id)).toEqual(['Intro', 'Verse'])
})
