import type { CompanionActionDefinitions } from '@companion-module/base'
import type { DeskContext } from '../desk-context.js'

export enum MainActions {}

export type MainActionSchemas = Record<MainActions, never>

export function createMainActions(_desk: DeskContext): CompanionActionDefinitions<MainActionSchemas> {
	const actions: CompanionActionDefinitions<MainActionSchemas> = {}
	return actions
}
