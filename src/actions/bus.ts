import type { CompanionActionDefinitions } from '@companion-module/base'
import type { InstanceBaseExt } from '../types.js'
import type { WingConfig } from '../config.js'

export enum BusActions {}

export type BusActionSchemas = Record<BusActions, never>

export function createBusActions(_self: InstanceBaseExt<WingConfig>): CompanionActionDefinitions<BusActionSchemas> {
	const actions: CompanionActionDefinitions<BusActionSchemas> = {}

	return actions
}
