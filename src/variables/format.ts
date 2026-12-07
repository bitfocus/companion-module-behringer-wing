import type { VariableDefinition } from './index.js'

export type ConsoleValue = number | string

/** `type` is the OSC type tag of the console's native argument, such as `i` or `f`. */
export type VariableFormat = (value: ConsoleValue, type?: string) => ConsoleValue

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

export type DurationStyle = 'ss' | 'mm:ss' | 'hh:mm:ss'

export function duration(unit: 's' | 'ms', style: DurationStyle): VariableFormat {
	const digits = (n: number, width: number) => n.toString().padStart(width, '0')
	return (value) => {
		const seconds = unit === 'ms' ? Math.floor((value as number) / 1000) : (value as number)
		if (style === 'ss') return seconds.toString()
		if (style === 'mm:ss') return `${digits(Math.floor(seconds / 60), 3)}:${digits(seconds % 60, 2)}`
		return `${digits(Math.floor(seconds / 3600), 2)}:${digits(Math.floor((seconds % 3600) / 60), 2)}:${digits(seconds % 60, 2)}`
	}
}

const DurationStyles = [
	['ss', 'ss'],
	['mm_ss', 'mm:ss'],
	['hh_mm_ss', 'hh:mm:ss'],
] as const satisfies readonly [string, DurationStyle][]

export function durationVariables(
	variableId: string,
	name: string,
	path: string,
	unit: 's' | 'ms',
): VariableDefinition[] {
	return DurationStyles.map(([suffix, style]) => ({
		variableId: `${variableId}_${suffix}`,
		name: `${name} (${style})`,
		path,
		format: duration(unit, style),
	}))
}
