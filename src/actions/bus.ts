import type { CompanionActionDefinitions } from '@companion-module/base'
import type { DeskContext } from '../desk-context.js'

export enum BusActions {}

export type BusActionSchemas = Record<BusActions, never>

export function createBusActions(_desk: DeskContext): CompanionActionDefinitions<BusActionSchemas> {
	const actions: CompanionActionDefinitions<BusActionSchemas> = {}

	return actions
}
