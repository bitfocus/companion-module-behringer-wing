import type { CompanionActionDefinitions } from '@companion-module/base'
import type WingInstance from '../../src/index.ts'
import { createActions } from '../../src/actions/index.ts'
import { createCommonActions } from '../../src/actions/common.ts'
import { createOscActions } from '../../src/actions/osc.ts'
import { createChannelActions } from '../../src/actions/channel.ts'
import { createBusActions } from '../../src/actions/bus.ts'
import { createAuxActions } from '../../src/actions/auxes.ts'
import { createMainActions } from '../../src/actions/main.ts'
import { createMatrixActions } from '../../src/actions/matrix.ts'
import { createUsbPlayerActions } from '../../src/actions/usbplayer.ts'
import { createCardsActions } from '../../src/actions/cards.ts'
import { createConfigurationActions } from '../../src/actions/config.ts'
import { createControlActions } from '../../src/actions/control.ts'
import { createIoActions } from '../../src/actions/io.ts'
import { createFxActions } from '../../src/actions/fx.ts'
import { GetFeedbacksList } from '../../src/feedbacks/index.ts'

export interface OptionDefinition {
	id: string
	type: string
	label?: string
	default?: unknown
	min?: number
	max?: number
	step?: number
	choices?: { id: string | number; label: string }[]
}

export interface Definition {
	name: string
	options: OptionDefinition[]
	/** Feedbacks only. */
	type?: string
}

/** The sections of the console verification table, keyed by the source file an action comes from. */
export type Category =
	| 'common'
	| 'osc'
	| 'channel'
	| 'bus'
	| 'aux'
	| 'main'
	| 'matrix'
	| 'usbplayer'
	| 'cards'
	| 'config'
	| 'control'
	| 'io'
	| 'fx'

export interface Definitions {
	actions: Record<string, Definition>
	feedbacks: Record<string, Definition>
	categories: Record<string, Category>
}

type Factory = (self: WingInstance) => CompanionActionDefinitions

const FACTORIES: [Category, Factory][] = [
	['common', createCommonActions],
	['osc', createOscActions],
	['channel', createChannelActions],
	['bus', createBusActions],
	['aux', createAuxActions],
	['main', createMainActions],
	['matrix', createMatrixActions],
	['usbplayer', createUsbPlayerActions],
	['cards', createCardsActions],
	['config', createConfigurationActions],
	['control', createControlActions],
	['io', createIoActions],
	['fx', createFxActions],
]

/** The definitions as the module builds them for its current model; an action left undefined for the model is absent. */
export function readDefinitions(instance: WingInstance): Definitions {
	const defined = <T>(record: Record<string, T | undefined>): Record<string, T> =>
		Object.fromEntries(Object.entries(record).filter(([, value]) => value !== undefined)) as Record<string, T>
	const categories: Record<string, Category> = {}
	for (const [category, factory] of FACTORIES) {
		for (const id of Object.keys(defined(factory(instance)))) categories[id] ??= category
	}
	return {
		actions: defined(createActions(instance) as Record<string, Definition | undefined>),
		feedbacks: defined(GetFeedbacksList(instance) as Record<string, Definition | undefined>),
		categories,
	}
}
