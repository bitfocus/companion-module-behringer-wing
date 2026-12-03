import type { Value } from './tree.ts'

/** The Custom Control parts under `/$ctl/user/<bank>/<1..4>`: upper and lower button, and encoder. */
export type ControlKind = 'bu' | 'bd' | 'enc'

export const MIDI_BUTTON_MODES: Readonly<Record<string, readonly string[]>> = {
	MIDICCT: ['ch', 'cc', 'val'],
	MIDICCP: ['ch', 'cc', 'val'],
	MIDINT: ['ch', 'note', 'val'],
	MIDINP: ['ch', 'note', 'val'],
}

export const MIDI_ENCODER_MODES: Readonly<Record<string, readonly string[]>> = {
	MIDICC: ['ch', 'cc', 'val'],
}

const CONTROL = /^\/\$ctl\/user\/(\d+|U[1-4]|MM|D[1-4])\/[1-4]\/(bu|bd|enc)$/
const MODE_CHILD = /^(\/\$ctl\/user\/(?:\d+|U[1-4]|MM|D[1-4])\/[1-4]\/(bu|bd|enc))\/(ch|cc|note|val)$/

/** The children a mode adds to a control; none for a mode that is not a MIDI mode. */
export function modeChildren(kind: ControlKind, mode: Value | undefined): readonly string[] {
	const modes = kind === 'enc' ? MIDI_ENCODER_MODES : MIDI_BUTTON_MODES
	return (typeof mode === 'string' && Object.hasOwn(modes, mode) && modes[mode]) || []
}

/** The control a path names, with the bank (`U1`, `3` …) it sits in; undefined for any other path. */
export function parseControl(path: string): { bank: string; kind: ControlKind } | undefined {
	const match = CONTROL.exec(path)
	return match ? { bank: match[1], kind: match[2] as ControlKind } : undefined
}

/** For a child that only exists in some modes: the `mode` param that decides it and the children that mode allows. */
export function gatedChild(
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
