import { readFileSync } from 'node:fs'
import type osc from 'osc'
import { delayAmountPath, definitionInMode, delayModePath } from './delay.ts'
import { applyConsoleValue } from './set-rules.ts'
import { baselineValue, type Tree, type Value } from './tree.ts'

/** Path to value, laid over the baseline, in the terms a Get reports. A value is a number, or the console's text. */
export type StartupState = Record<string, Value>

export function readStateFile(path: string): StartupState {
	const parsed: unknown = JSON.parse(readFileSync(path, 'utf8'))
	if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
		throw new Error(`State file ${path} must be a JSON object of path to value`)
	}
	for (const [key, value] of Object.entries(parsed)) {
		if (typeof value !== 'number' && typeof value !== 'string') {
			throw new Error(`State file ${path}: ${key} must be a number or a string`)
		}
	}
	return parsed as StartupState
}

/** Converts each entry by the console's Set rules, so a typo fails the start instead of hiding in the tree. */
export function resolveState(tree: Tree, state: StartupState): Map<string, Value> {
	const resolved = new Map<string, Value>()
	const filled = { ...state }
	for (const path of Object.keys(state)) {
		const amount = delayAmountPath(path)
		const definition = amount && tree.lookup(amount)
		if (definition && !Object.hasOwn(filled, amount)) filled[amount] = baselineValue(definition)
	}
	// A delay amount comes last, so it is read in the mode the state gives it.
	const entries = Object.entries(filled).sort(([a], [b]) => Number(isDelay(a)) - Number(isDelay(b)))
	for (const [path, value] of entries) {
		const base = tree.lookup(path)
		if (!base) throw new Error(`State: unknown path ${path}`)
		const definition = definitionInMode(path, base, (modePath) => resolved.get(modePath))
		const arg: osc.MetaArgument = typeof value === 'number' ? { type: 'f', value } : { type: 's', value }
		const outcome = applyConsoleValue(definition, arg)
		if (outcome.value === undefined) throw new Error(`State: ${path} does not accept ${JSON.stringify(value)}`)
		resolved.set(path, outcome.value)
	}
	return resolved
}

function isDelay(path: string): boolean {
	return delayModePath(path) !== undefined
}
