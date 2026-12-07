import { describe, expect, it } from 'vitest'
import type { CompanionInputFieldDropdown } from '@companion-module/base'
import { getSendFields } from '../fields.js'

const named = (...ids: string[]) => ids.map((id) => ({ id, label: id }))
const choices = {
	channels: named('/ch/1'),
	auxes: named('/aux/1'),
	busses: named('/bus/1'),
	mains: named('/main/1'),
	matrices: named('/mtx/1'),
}

const ids = (fields: readonly { id: string }[], id: string) =>
	(fields.find((field) => field.id === id) as CompanionInputFieldDropdown).choices.map((choice) => choice.id)

describe('getSendFields', () => {
	const fields = getSendFields(choices)

	it.each(['single', 'multi'] as const)(
		'%s lists every Send Source and Send Destination, with the main note',
		(kind) => {
			expect(ids(fields[kind], 'src')).toEqual(['/ch/1', '/aux/1', '/bus/1', '/main/1'])
			expect(ids(fields[kind], 'dest')).toEqual(['/bus/1', '/main/1', '/mtx/1'])
			expect(fields[kind].find((field) => field.id === 'send_dest_note')).toMatchObject({
				type: 'static-text',
				value: 'Main sources can only send to Matrices.',
			})
		},
	)

	it.each(['panSingle', 'panMulti'] as const)('%s lists channels and auxes to busses and matrices', (kind) => {
		expect(ids(fields[kind], 'src')).toEqual(['/ch/1', '/aux/1'])
		expect(ids(fields[kind], 'dest')).toEqual(['/bus/1', '/mtx/1'])
	})

	it('lets several sources be picked only in the multi fields', () => {
		expect(fields.single[0].type).toBe('dropdown')
		expect(fields.multi[0].type).toBe('multidropdown')
		expect(fields.panSingle[0].type).toBe('dropdown')
		expect(fields.panMulti[0].type).toBe('multidropdown')
	})
})
