import type { CompanionActionDefinitions } from '@companion-module/base'
import type { DeskContext } from '../desk-context.js'

export enum AuxActions {}

export type AuxActionSchemas = Record<AuxActions, never>

export function createAuxActions(_desk: DeskContext): CompanionActionDefinitions<AuxActionSchemas> {
	const actions: CompanionActionDefinitions<AuxActionSchemas> = {}

	return actions
}
