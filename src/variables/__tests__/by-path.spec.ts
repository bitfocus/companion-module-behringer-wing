import { describe, expect, it } from 'vitest'
import { variablesByPath, type VariableDefinition } from '../index.js'

describe('variablesByPath', () => {
	const double = (value: number | string) => (value as number) * 2
	const half = (value: number | string) => (value as number) / 2

	it('finds a new variable by its path with nothing but its definition', () => {
		const index = variablesByPath([{ variableId: 'x_double', name: 'X', path: '/x', format: double }])

		expect(index.get('/x')?.map(({ variableId, format }) => [variableId, format(4)])).toEqual([['x_double', 8]])
	})

	it('lists every variable formatted from the same path', () => {
		const definitions: VariableDefinition[] = [
			{ variableId: 'x_double', name: 'X', path: '/x', format: double },
			{ variableId: 'y', name: 'Y', path: '/y', format: double },
			{ variableId: 'x_half', name: 'X half', path: '/x', format: half },
		]

		expect(
			variablesByPath(definitions)
				.get('/x')
				?.map((v) => v.variableId),
		).toEqual(['x_double', 'x_half'])
	})

	it('knows no path that no definition names', () => {
		expect(variablesByPath([{ variableId: 'x', name: 'X', path: '/x', format: double }]).get('/y')).toBeUndefined()
	})
})
