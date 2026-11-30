import type { FloatDefinition } from './tree.ts'

const MAX_DECIMALS = 6

/** The nearest step position to `value`, rounded to the decimals that step needs so float noise never reaches the ascii. */
export function snapToStep(definition: FloatDefinition, value: number): number {
	const { min, max, steps } = definition
	if (steps === undefined || steps < 2) return value
	let snapped: number
	if (definition.scale === 'log' && min > 0) {
		const ratio = Math.log(max / min) / (steps - 1)
		snapped = min * Math.exp(Math.round(Math.log(value / min) / ratio) * ratio)
	} else {
		const size = (max - min) / (steps - 1)
		snapped = min + Math.round((value - min) / size) * size
	}
	const rounded = Number(snapped.toFixed(stepDecimals(definition, snapped)))
	return Math.min(Math.max(rounded, min), max)
}

/** How many decimals tell neighbouring steps apart at `value`; a log step widens with the value. */
export function stepDecimals(definition: FloatDefinition, value: number): number {
	const { min, max, steps } = definition
	if (steps === undefined || steps < 2) return MAX_DECIMALS
	if (definition.scale === 'log' && min > 0) {
		const size = Math.abs(value) * (Math.pow(max / min, 1 / (steps - 1)) - 1)
		return size > 0 ? clampDecimals(Math.ceil(-Math.log10(size))) : 0
	}
	const size = (max - min) / (steps - 1)
	for (let decimals = 0; decimals < MAX_DECIMALS; decimals++) {
		const scaled = size * 10 ** decimals
		// The dump's ranges carry float noise, so a step counts as whole within a hundredth.
		if (Math.abs(scaled - Math.round(scaled)) < 0.01) return decimals
	}
	return MAX_DECIMALS
}

function clampDecimals(decimals: number): number {
	return Math.min(Math.max(decimals, 0), MAX_DECIMALS)
}
