import type { Definition, FloatDefinition, Value } from './tree.ts'

// Meters keeps the definitions' own range, which libwing read off a console.
const MODE_RANGES: Readonly<Record<string, FloatDefinition>> = {
	FT: { type: 'float', min: 0.5, max: 500, steps: 1000, unit: 'feet' },
	MS: { type: 'float', min: 0.5, max: 500, steps: 4996, unit: 'ms' },
	SMP: { type: 'float', min: 16, max: 500, steps: 485, unit: 'samples' },
}

const INPUT_DELAY = /^(\/(?:ch|aux)\/\d+\/in\/set)\/dly$/
const STRIP_DELAY = /^(\/(?:bus|mtx|main)\/\d+\/dly)\/dly$/

export function delayModePath(path: string): string | undefined {
	const input = INPUT_DELAY.exec(path)
	if (input) return `${input[1]}/dlymode`
	const strip = STRIP_DELAY.exec(path)
	return strip ? `${strip[1]}/mode` : undefined
}

export function delayAmountPath(path: string): string | undefined {
	if (/^\/(?:ch|aux)\/\d+\/in\/set\/dlymode$/.test(path)) return path.slice(0, -'mode'.length)
	if (/^\/(?:bus|mtx|main)\/\d+\/dly\/mode$/.test(path)) return path.slice(0, -'mode'.length) + 'dly'
	return undefined
}

export function definitionInMode(
	path: string,
	definition: Definition,
	valueOf: (path: string) => Value | undefined,
): Definition {
	const modePath = delayModePath(path)
	if (!modePath || definition.type !== 'float') return definition
	const mode = valueOf(modePath)
	return (typeof mode === 'string' && Object.hasOwn(MODE_RANGES, mode) && MODE_RANGES[mode]) || definition
}
