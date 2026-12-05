import { describe, expect, test } from 'vitest'
import type { LogEntry } from '../../log.ts'
import { createFilter, formatEntry, formatStatus } from '../format.ts'

const at = (ms: number): number => new Date(2026, 10, 30, 12, 3, 4, ms).getTime()

describe('formatEntry', () => {
	test.each<[LogEntry, string]>([
		[
			{ time: at(512), direction: 'in', peer: 'module', address: '/ch/1/fdr', args: [{ type: 'i', value: 0 }] },
			'12:03:04.512 ← module          /ch/1/fdr ,i 0',
		],
		[
			{ time: at(513), direction: 'in', peer: 'module', address: '/ch/1/fdr', args: [] },
			'12:03:04.513 ← module          /ch/1/fdr',
		],
		[
			{
				time: at(513),
				direction: 'out',
				peer: 'module',
				address: '/ch/1/fdr',
				args: [
					{ type: 's', value: '0.0' },
					{ type: 'f', value: 0.75 },
					{ type: 'f', value: 0 },
				],
			},
			'12:03:04.513 → module          /ch/1/fdr ,sff "0.0" 0.75 0.0',
		],
		[
			{
				time: at(20),
				direction: 'in',
				peer: '127.0.0.1:53012',
				address: '/bus/3/send/1/pan',
				args: [],
				problem: 'unknown',
			},
			'12:03:04.020 ← 127.0.0.1:53012 /bus/3/send/1/pan          ! unknown',
		],
	])('%#', (entry, line) => {
		expect(formatEntry(entry)).toBe(line)
	})

	test('shows a float that arrived as float32 at its single precision', () => {
		const entry: LogEntry = {
			time: at(0),
			direction: 'in',
			peer: 'module',
			address: '/ch/1/pan',
			args: [{ type: 'f', value: Math.fround(0.3) }],
		}

		expect(formatEntry(entry)).toBe('12:03:04.000 ← module          /ch/1/pan ,f 0.3')
	})
})

describe('createFilter', () => {
	test('hides /? and /*S by default', () => {
		const show = createFilter()

		expect(['/?', '/*S', '/ch/1/fdr', '/*s'].filter(show)).toEqual(['/ch/1/fdr', '/*s'])
	})

	test('all shows everything', () => {
		const show = createFilter('all')

		expect(['/?', '/*S', '/ch/1/fdr'].filter(show)).toEqual(['/?', '/*S', '/ch/1/fdr'])
	})

	test('a glob shows only matching addresses; * spans path segments, ? one character', () => {
		expect(['/ch/1/fdr', '/ch/12/mute', '/bus/1/fdr', '/*S'].filter(createFilter('/ch/*'))).toEqual([
			'/ch/1/fdr',
			'/ch/12/mute',
		])
		expect(['/ch/1/fdr', '/ch/12/fdr', '/ch/1/mute'].filter(createFilter('/ch/?/fdr'))).toEqual(['/ch/1/fdr'])
		expect(['/ch/1/$fdr', '/ch/1/fdr'].filter(createFilter('/ch/1/$fdr'))).toEqual(['/ch/1/$fdr'])
	})
})

describe('formatStatus', () => {
	test('names the holder and the seconds since its renewal', () => {
		const status = {
			model: 'compact' as const,
			host: '127.0.0.1',
			port: 2223,
			nativePort: 2222,
			meters: [],
			holder: { peer: '127.0.0.1:53012', renewedAt: 1_000_000 },
		}

		expect(formatStatus(status, 1_003_250)).toEqual([
			'Model         compact',
			'Bind address  127.0.0.1:2223',
			'Subscription  127.0.0.1:53012, renewed 3.3 s ago',
			'Native port   127.0.0.1:2222',
			'Meters        none',
		])
	})

	test('lists each meter report on its own line', () => {
		const status = {
			model: 'compact' as const,
			host: '127.0.0.1',
			port: 2223,
			nativePort: 2222,
			meters: [
				{ peer: '127.0.0.1:50000', udpPort: 14135, id: 2, meters: 40, renewedAt: 1_000_000 },
				{ peer: '127.0.0.1:50001', id: 7, meters: 1, renewedAt: 1_002_000 },
			],
		}

		expect(formatStatus(status, 1_003_250).slice(4)).toEqual([
			'Meters        127.0.0.1:50000 id 2, 40 meters to UDP 14135, renewed 3.3 s ago',
			'              127.0.0.1:50001 id 7, 1 meter to UDP (no port yet), renewed 1.3 s ago',
		])
	})

	test('counts the open native connections', () => {
		const status = { model: 'full' as const, host: '127.0.0.1', port: 2223, nativePort: 2222, meters: [] }

		expect(formatStatus({ ...status, nativeClients: 2 }, 0)[3]).toBe('Native port   127.0.0.1:2222, 2 clients')
		expect(formatStatus({ ...status, nativeClients: 1 }, 0)[3]).toBe('Native port   127.0.0.1:2222, 1 client')
	})

	test('says when nobody holds the Subscription', () => {
		expect(formatStatus({ model: 'full', host: '0.0.0.0', port: 3000, nativePort: 3001, meters: [] }, 0)[2]).toBe(
			'Subscription  none',
		)
	})
})
