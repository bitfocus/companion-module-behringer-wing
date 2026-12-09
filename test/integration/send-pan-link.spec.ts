import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { InstanceStatus } from '@companion-module/base'
import { startEmulator, type Emulator } from '../../emulator/src/index.ts'
import { startFakeHost, useIntegrationTimers, type FakeHost, type PlacedAction } from './fake-host.ts'

let emulator: Emulator
let host: FakeHost

beforeEach(async () => {
	useIntegrationTimers()
	emulator = await startEmulator()
	host = await startFakeHost({ consolePort: emulator.port, nativePort: emulator.nativePort })
	await host.until(() => host.status.status === InstanceStatus.Ok)
})

afterEach(async () => {
	await host.stop()
	await emulator.stop()
	vi.useRealTimers()
})

async function pressAndWait(action: PlacedAction): Promise<void> {
	let done = false
	void action.press().then(() => (done = true))
	await host.until(() => done)
}

it.each([
	['/ch/1', '/mtx/2', '/ch/1/send/MX2/plink', 'ch1_mtx2_pan_link'],
	['/aux/3', '/bus/4', '/aux/3/send/4/plink', 'aux3_bus4_pan_link'],
])(
	'Set Send Pan Link %s -> %s sets each state, and the feedback and variable follow',
	async (src, dest, path, variable) => {
		const reversed = host.placeFeedback('send-pan-link', { src, dest, link: '2' })
		await host.until(() => host.variables[variable] === 0)
		expect(reversed.value).toBe(false)

		await pressAndWait(host.placeAction('set-send-pan-link', { src, dest, link: '2' }))
		await host.until(() => emulator.get(path).value === 2)
		await host.until(() => reversed.value === true)
		await host.until(() => host.variables[variable] === 2)

		await pressAndWait(host.placeAction('set-send-pan-link', { src, dest, link: '1' }))
		await host.until(() => emulator.get(path).value === 1)
		await host.until(() => reversed.value === false)

		await pressAndWait(host.placeAction('set-send-pan-link', { src, dest, link: '0' }))
		await host.until(() => emulator.get(path).value === 0)
		await host.until(() => host.variables[variable] === 0)
	},
)

it.each([
	['/ch/2', '/bus/1', '/ch/2/send/1/pon', 'ch2_bus1_pre_always_on'],
	['/aux/1', '/mtx/8', '/aux/1/send/MX8/pon', 'aux1_mtx8_pre_always_on'],
])('Set Send Pre Always On %s -> %s turns it on, off and toggles it', async (src, dest, path, variable) => {
	const on = host.placeFeedback('send-pre-always-on', { src, dest, pon: '1' })
	await host.until(() => host.variables[variable] === 0)
	expect(on.value).toBe(false)

	await pressAndWait(host.placeAction('set-send-pre-always-on', { src, dest, pon: '1' }))
	await host.until(() => emulator.get(path).value === 1)
	await host.until(() => on.value === true)
	await host.until(() => host.variables[variable] === 1)

	await pressAndWait(host.placeAction('set-send-pre-always-on', { src, dest, pon: '0' }))
	await host.until(() => emulator.get(path).value === 0)
	await host.until(() => on.value === false)

	await pressAndWait(host.placeAction('set-send-pre-always-on', { src, dest, pon: '-1' }))
	await host.until(() => emulator.get(path).value === 1)
	await host.until(() => on.value === true)
})

it.each([
	['set-send-pan-link', { link: '1' }, 'pan link'],
	['set-send-pre-always-on', { pon: '1' }, 'pre always on'],
])('%s warns and sends nothing for a send without it', async (actionId, value, label) => {
	const sets = () =>
		emulator.log.filter(
			(entry) => entry.direction === 'in' && entry.args.length === 1 && /\/(plink|pon)$/.test(entry.address),
		)

	await pressAndWait(host.placeAction(actionId, { src: '/bus/1', dest: '/bus/2', ...value }))
	await pressAndWait(host.placeAction(actionId, { src: '/ch/1', dest: '/main/1', ...value }))
	await host.advance(100)

	expect(sets()).toEqual([])
	const warnings = host.logs.filter((line) => line.level === 'warn' && line.message.includes(label))
	expect(warnings.map((line) => line.message)).toEqual([
		`Send Bus 1 → Bus 2 skipped: it has no ${label}`,
		`Send Channel 1 → Main 1 skipped: it has no ${label}`,
	])
})

it('sets the pan link of several sources at once', async () => {
	await pressAndWait(
		host.placeAction('set-send-pan-link', { src: ['/ch/1', '/ch/2', '/aux/1'], dest: '/bus/2', link: '2' }),
	)

	for (const path of ['/ch/1/send/2/plink', '/ch/2/send/2/plink', '/aux/1/send/2/plink'])
		await host.until(() => emulator.get(path).value === 2)
})
