import type { Value } from './tree.ts'

/** The Custom Control parts under `/$ctl/user/<bank>/<1..4>`: upper and lower button, and encoder. */
export type ControlKind = 'bu' | 'bd' | 'enc'

const MIDI_BUTTON_MODES: Readonly<Record<string, readonly string[]>> = {
	MIDICCT: ['ch', 'cc', 'val'],
	MIDICCP: ['ch', 'cc', 'val'],
	MIDINT: ['ch', 'note', 'val'],
	MIDINP: ['ch', 'note', 'val'],
}

const MIDI_ENCODER_MODES: Readonly<Record<string, readonly string[]>> = {
	MIDICC: ['ch', 'cc', 'val'],
}

const CONTROL = /^\/\$ctl\/user\/(\d+|U[1-4]|MM|D[1-4])\/[1-4]\/(bu|bd|enc)$/
const MODE_CHILD = /^(\/\$ctl\/user\/(?:\d+|U[1-4]|MM|D[1-4])\/[1-4]\/(bu|bd|enc))\/(ch|cc|note|val)$/

/** The children a mode adds to a control; none for a mode that is not a MIDI mode. */
export function modeChildren(kind: ControlKind, mode: Value | undefined): readonly string[] {
	const modes = kind === 'enc' ? MIDI_ENCODER_MODES : MIDI_BUTTON_MODES
	return (typeof mode === 'string' && Object.hasOwn(modes, mode) && modes[mode]) || []
}

/** The control a path names and its bank; undefined for any other path. */
export function parseControl(path: string): { bank: string; kind: ControlKind } | undefined {
	const match = CONTROL.exec(path)
	return match ? { bank: match[1], kind: match[2] as ControlKind } : undefined
}

/** For a child that only exists in some modes: the `mode` param that decides it and the children that mode allows. */
function gatedChild(
	path: string,
	valueOf: (path: string) => Value | undefined,
): { modePath: string; allowed: readonly string[] } | undefined {
	const match = MODE_CHILD.exec(path)
	if (!match) return undefined
	const modePath = `${match[1]}/mode`
	return { modePath, allowed: modeChildren(match[2] as ControlKind, valueOf(modePath)) }
}

/**
 * False for a mode child whose control is not in a mode that has it. The tree holds every mode child, as the console
 * changes the shape of its tree with the mode.
 */
export function isPresent(path: string, valueOf: (path: string) => Value | undefined): boolean {
	const gated = gatedChild(path, valueOf)
	return !gated || gated.allowed.includes(path.slice(path.lastIndexOf('/') + 1))
}

const VAL_MAX = 127
const PUSH_MODES = new Set(['MIDICCP', 'MIDINP'])

export type ControlAction = { name: 'press' } | { name: 'release' } | { name: 'turn'; delta: number }

/** What a console-side action on a Custom Control did. */
export interface ControlOutcome {
	/** The value pushed to `…/val`; undefined when nothing was pushed. */
	value?: number
	/** Why nothing was pushed. */
	skipped?: string
	problem?: 'clamped'
}

/**
 * What a console-side action on a control in `mode` does to its stored `val`. A push mode sends 127 on press and 0 on
 * release, as a WING Compact did. Unverified defaults: a toggle mode flips between 127 and 0 on press, and an encoder
 * turns an absolute `val` within 0..127.
 */
export function controlStep(kind: ControlKind, mode: Value, action: ControlAction, stored: number): ControlOutcome {
	if (modeChildren(kind, mode).length === 0) return { skipped: `mode ${mode} is not a MIDI mode` }
	const push = PUSH_MODES.has(String(mode))
	switch (action.name) {
		case 'press':
			return { value: push || stored === 0 ? VAL_MAX : 0 }
		case 'release':
			return push ? { value: 0 } : { skipped: 'toggle mode' }
		case 'turn': {
			const target = stored + action.delta
			const value = Math.min(Math.max(target, 0), VAL_MAX)
			if (value === stored) return { skipped: 'at limit' }
			return value === target ? { value } : { value, problem: 'clamped' }
		}
	}
}

/**
 * Why the console model lacks a bank, or undefined when it has it. The tree is the same on every model, as on the
 * console, so only the console-side actions check this.
 */
export function missingHardware(compact: boolean, modelName: string, bank: string): string | undefined {
	const layer = /^\d+$/.test(bank)
	if (compact && layer) return `${modelName} has no layer banks (1..16)`
	if (!compact && !layer) return `${modelName} has no Compact banks (${bank})`
	return undefined
}
