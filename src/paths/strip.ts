export const STRIP_KINDS = ['ch', 'aux', 'bus', 'mtx', 'main', 'dca', 'mgrp'] as const
export type StripKind = (typeof STRIP_KINDS)[number]

/** One strip of the desk. `K` narrows the kind when it is known at compile time. */
export interface Strip<K extends StripKind = StripKind> {
	readonly kind: K
	readonly index: number
}

export function isStripKind(value: string): value is StripKind {
	return (STRIP_KINDS as readonly string[]).includes(value)
}

/**
 * @param text a positive decimal integer without sign or leading zeros
 * @returns the number, or undefined for anything else
 */
export function parseIndex(text: string | undefined): number | undefined {
	const n = Number(text)
	return Number.isInteger(n) && n > 0 && String(n) === text ? n : undefined
}

/**
 * @param sel a strip selection as the option values hold it, such as `/ch/1`. Leading zeros in the index and one
 * trailing slash are accepted, since expressions may produce them.
 * @returns the strip, or undefined when `sel` names no strip
 */
export function parseStrip(sel: string): Strip | undefined {
	const [root, kind, index, ...rest] = (sel.endsWith('/') ? sel.slice(0, -1) : sel).split('/')
	if (root !== '' || rest.length > 0 || kind === undefined || !isStripKind(kind)) return undefined
	// parseIndex stays strict so that `match` never takes a padded console address
	const n = parseIndex(index?.replace(/^0+(?=\d)/, ''))
	return n === undefined ? undefined : { kind, index: n }
}

/** @returns the strip's selection and path prefix, such as `/ch/1` */
export function stripId(strip: Strip): string {
	return `/${strip.kind}/${strip.index}`
}
