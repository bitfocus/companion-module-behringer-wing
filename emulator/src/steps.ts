import { clampToRange, type FloatDefinition } from './tree.ts'

const MAX_DECIMALS = 6

/** The nearest step position to `value`. A linear step is rounded to the decimals it needs, so float noise never reaches the ascii. */
export function snapToStep(definition: FloatDefinition, value: number): number {
	const { min, max, steps } = definition
	if (steps === undefined || steps < 2) return value
	let snapped: number
	if (definition.scale === 'log' && min > 0) {
		const ratio = Math.log(max / min) / (steps - 1)
		// Not rounded: the console keeps log steps exact, which the ascii shows
		snapped = Number((min * Math.exp(Math.round(Math.log(value / min) / ratio) * ratio)).toPrecision(8))
	} else {
		const size = (max - min) / (steps - 1)
		snapped = Number((min + Math.round((value - min) / size) * size).toFixed(stepDecimals(definition)))
	}
	return clampToRange(definition, snapped)
}

/** How many decimals tell neighbouring linear steps apart. */
export function stepDecimals(definition: FloatDefinition): number {
	const { min, max, steps } = definition
	if (steps === undefined || steps < 2) return MAX_DECIMALS
	const size = (max - min) / (steps - 1)
	for (let decimals = 0; decimals < MAX_DECIMALS; decimals++) {
		const scaled = size * 10 ** decimals
		// The dump's ranges carry float noise, so a step counts as whole within a hundredth.
		if (Math.abs(scaled - Math.round(scaled)) < 0.01) return decimals
	}
	return MAX_DECIMALS
}
