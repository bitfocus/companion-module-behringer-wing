import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest'
import { StartupRequests } from '../startup-requests.js'
import type { ConsoleWire } from '../console-session.js'
import { getDeskModel } from '../../models/index.js'
import { getAllVariables, type VariableGroup } from '../../variables/index.js'

const model = getDeskModel()

describe('startup requests', () => {
	let get: Mock<ConsoleWire['get']>
	let requests: StartupRequests

	const sentPaths = () => get.mock.calls.map(([path]) => path)

	beforeEach(() => {
		vi.useFakeTimers()
		get = vi.fn<ConsoleWire['get']>()
		requests = new StartupRequests({ get })
	})

	afterEach(() => {
		vi.useRealTimers()
	})

	it('request the name of every strip, dca and mute group', () => {
		requests.requestNames(model)
		expect(sentPaths()).toEqual(
			expect.arrayContaining([
				'/ch/1/$name',
				`/ch/${model.channels}/$name`,
				'/aux/1/$name',
				'/bus/1/name',
				'/mtx/1/$name',
				'/main/1/$name',
				'/dca/1/name',
				'/mgrp/1/name',
			]),
		)
	})

	describe('variable prefetch', () => {
		async function prefetch(skipped?: VariableGroup[]): Promise<string[]> {
			requests.prefetchVariables(model, { skippedVariableGroups: skipped })
			await vi.runAllTimersAsync()
			return sentPaths()
		}

		it('requests every group when no skip list is configured', async () => {
			const paths = await prefetch()
			expect(paths).toEqual(
				expect.arrayContaining([
					'/ch/1/fdr',
					'/ch/1/send/1/lvl',
					'/play/$actstate',
					'/cards/wlive/$actlink',
					'/$ctl/$stat/sof',
				]),
			)
		})

		it('requests nothing for skipped groups', async () => {
			const paths = await prefetch(['channel-sends', 'usb', 'wlive', 'show-control'])
			expect(paths).toContain('/ch/1/fdr')
			expect(paths).not.toContain('/ch/1/send/1/lvl')
			expect(paths).not.toContain('/play/$actstate')
			expect(paths).not.toContain('/cards/wlive/$actlink')
			expect(paths).not.toContain('/$ctl/$stat/sof')
			expect(paths).not.toContain('/$ctl/lib/$actidx')
		})

		it('keeps requesting desk status and the scene list, which the module needs besides the variables', async () => {
			const paths = await prefetch(['show-control'])
			expect(paths).toContain('/io/altsw')
			expect(paths).toContain('/$ctl/lib')
		})

		it('requests every path the loaded variables are read from, once each', async () => {
			const paths = await prefetch(['channel-sends', 'aux-sends', 'bus-sends', 'main-sends'])
			const defined = getAllVariables(model, ['usb', 'wlive', 'show-control', 'talkback', 'gpio', 'fx']).flatMap((v) =>
				v.path === undefined ? [] : [v.path].flat(),
			)

			expect(new Set(paths)).toEqual(new Set([...defined, '/$ctl/lib']))
			expect(paths).toHaveLength(new Set(paths).size)
		})

		it('requests the groups not skipped', async () => {
			const paths = await prefetch(['channel-sends'])
			expect(paths).toContain('/play/$actstate')
			expect(paths).toContain('/bus/1/send/2/lvl')
			expect(paths).not.toContain('/ch/1/send/1/lvl')
		})

		describe('in chunks', () => {
			const CHUNK_WAIT = 100
			const chunked = { startupVariableRequestChunkSize: 100, startupVariableRequestChunkWait: CHUNK_WAIT }

			it('sends nothing more once cancelled', async () => {
				requests.prefetchVariables(model, chunked)
				await vi.advanceTimersByTimeAsync(0)
				const sentBeforeCancel = get.mock.calls.length

				requests.cancel()
				await vi.advanceTimersByTimeAsync(CHUNK_WAIT * 1000)

				expect(get).toHaveBeenCalledTimes(sentBeforeCancel)
			})

			it('requests each variable once when a second prefetch starts before the first is done', async () => {
				requests.prefetchVariables(model, chunked)
				await vi.advanceTimersByTimeAsync(CHUNK_WAIT * 1000)
				const lastChunkPath = sentPaths().at(-1)
				get.mockClear()

				requests.prefetchVariables(model, chunked)
				await vi.advanceTimersByTimeAsync(CHUNK_WAIT)
				requests.prefetchVariables(model, chunked)
				await vi.advanceTimersByTimeAsync(CHUNK_WAIT * 1000)

				expect(sentPaths().filter((path) => path === lastChunkPath)).toHaveLength(1)
			})
		})
	})

	it('keeps the prefetch out of the log and lists the library', async () => {
		requests.prefetchVariables(model, {})
		await vi.runAllTimersAsync()
		expect(get).toHaveBeenCalledWith('/ch/1/fdr', { quiet: true })
		expect(get).toHaveBeenCalledWith('/$ctl/lib', { node: '?' })
	})
})
