import type { CompanionActionDefinitions } from '@companion-module/base'
import type { InstanceBaseExt } from '../types.js'
import type { WingConfig } from '../config.js'

export enum MainActions {}

export type MainActionSchemas = Record<MainActions, never>

export function createMainActions(_self: InstanceBaseExt<WingConfig>): CompanionActionDefinitions<MainActionSchemas> {
	const actions: CompanionActionDefinitions<MainActionSchemas> = {}
	return actions
}
