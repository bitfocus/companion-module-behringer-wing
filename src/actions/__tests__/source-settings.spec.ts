import { describe, expect, it } from 'vitest'
import { captureLogs } from '../../__tests__/log-capture.js'
import type { SomeCompanionActionInputField } from '@companion-module/base'
import { setupActions } from './helpers.js'

const logs = captureLogs()

describe('Set Source Name, Colour, Icon and Tags', () => {
	it.each([
		['set-source-name', { group: 'A', source: 7, name: 'Kick' }, '/io/in/A/7/name', 'Kick'],
		['set-source-colour', { group: 'CRD', source: 64, colour: '9' }, '/io/in/CRD/64/col', 8],
		['set-source-icon', { group: 'LCL', source: 1, icon: '12' }, '/io/in/LCL/1/icon', 12],
		['set-source-tags', { group: 'USR', source: 48, tags: '#drums' }, '/io/in/USR/48/tags', '#drums'],
	])('%s sends the value to the source', async (actionId, options, path, value) => {
		const { fake, run } = setupActions()

		await run(actionId, options)

		expect(fake.sent).toEqual([{ path, value }])
	})

	it('accepts the source number as text, as an expression may give it', async () => {
		const { fake, run } = setupActions()

		await run('set-source-name', { group: 'B', source: '12', name: 'B12' })

		expect(fake.sent).toEqual([{ path: '/io/in/B/12/name', value: 'B12' }])
	})

	it.each([
		['a group the desk does not have', { group: 'BUS', source: 1 }],
		['a source beyond the group', { group: 'AES', source: 3 }],
		['source 0', { group: 'A', source: 0 }],
	])('sends nothing and warns for %s', async (_case, options) => {
		const { fake, run } = setupActions()

		await run('set-source-name', { ...options, name: 'X' })

		expect(fake.sent).toEqual([])
		expect(logs.warn).toHaveBeenCalledWith(expect.stringContaining('Set Source Name skipped'))
	})

	it('offers only the input groups the desk has', () => {
		const actions = setupActions().actions as Record<string, { options: SomeCompanionActionInputField[] }>
		const group = actions['set-source-name'].options.find((o) => o.id === 'group') as {
			choices: { id: string }[]
		}

		expect(group.choices.map((c) => c.id)).toEqual([
			'LCL',
			'AUX',
			'A',
			'B',
			'C',
			'SC',
			'USB',
			'CRD',
			'MOD',
			'PLAY',
			'AES',
			'USR',
			'OSC',
		])
	})

	it('offers the twelve source colours', () => {
		const actions = setupActions().actions as Record<string, { options: SomeCompanionActionInputField[] }>
		const colour = actions['set-source-colour'].options.find((o) => o.id === 'colour') as {
			choices: { id: string }[]
		}

		expect(colour.choices.map((c) => c.id)).toEqual(Array.from({ length: 12 }, (_, i) => String(i + 1)))
	})
})
