export type ConsoleValue = number | string

export type VariableFormat = (value: ConsoleValue) => ConsoleValue

function round(value: number, decimals: number): number {
	const factor = Math.pow(10, decimals)
	return Math.round(value * factor) / factor
}

export const asIs: VariableFormat = (value) => value

export const toNumber: VariableFormat = (value) => Number(value)

export const level: VariableFormat = (value) => {
	const rounded = round(value as number, 1)
	return rounded > -140 ? rounded : '-oo'
}

export const gain: VariableFormat = (value) => round(value as number, 1)

export const pan: VariableFormat = (value) => Math.round(value as number)

// The console's int counts from 0, its display and the colour choices of the actions from 1
export const colorNumber: VariableFormat = (value) => (value as number) + 1

export const mutedWhenOff: VariableFormat = (value) => Number(value != 1)
