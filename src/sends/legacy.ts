import type { CompanionMigrationOptionValues } from '@companion-module/base'
import { parseStrip } from '../paths/index.js'

/**
 * Only plain Main sources used `mainDest`.
 * @returns true if the options changed
 */
export function foldLegacyMainDest(options: CompanionMigrationOptionValues): boolean {
	if (!('mainDest' in options)) return false
	const src = options.src
	const isPlainMainSource =
		src?.isExpression === false && typeof src.value === 'string' && parseStrip(src.value)?.kind === 'main'
	if (isPlainMainSource && options.mainDest !== undefined) {
		options.dest = options.mainDest
	}
	delete options.mainDest
	return true
}
