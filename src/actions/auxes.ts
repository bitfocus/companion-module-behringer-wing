import type { CompanionActionDefinitions } from '@companion-module/base'
import type { InstanceBaseExt } from '../types.js'
import type { WingConfig } from '../config.js'

export enum AuxActions {}

export type AuxActionSchemas = Record<AuxActions, never>

export function createAuxActions(_self: InstanceBaseExt<WingConfig>): CompanionActionDefinitions<AuxActionSchemas> {
	const actions: CompanionActionDefinitions<AuxActionSchemas> = {}

	return actions
}
