import type { CompanionActionDefinitions } from '@companion-module/base'
import type { CompanionActionWithCallback } from './common.js'
import type { InstanceBaseExt } from '../types.js'
import type { WingConfig } from '../config.js'
import { getStringWithVariables } from './utils.js'
import { getTextField } from '../choices/common.js'

export enum OscActionId {
	SendOsc = 'send-osc',
}

export type OscArgumentType = 'none' | 'auto' | 'int' | 'float' | 'string'

export type EncodedOscArgument = { argument: number | string | undefined; preferFloat: boolean } | { warning: string }

/**
 * @param type the argument type chosen in the action
 * @param value the value text, variables already resolved
 * @returns the argument and float flag for `sendCommand`, or a warning if the value does not fit the type
 */
export function encodeOscArgument(type: OscArgumentType, value: string): EncodedOscArgument {
	switch (type) {
		case 'none':
			return { argument: undefined, preferFloat: false }
		case 'auto': {
			const text = value.trim()
			if (text === '') return { argument: undefined, preferFloat: false }
			const number = Number(text)
			return isNaN(number) ? { argument: value, preferFloat: false } : { argument: number, preferFloat: true }
		}
		case 'int': {
			const number = parseInt(value)
			return isNaN(number) ? { warning: `"${value}" is not a number` } : { argument: number, preferFloat: false }
		}
		case 'float': {
			const number = parseFloat(value)
			return isNaN(number) ? { warning: `"${value}" is not a number` } : { argument: number, preferFloat: true }
		}
		case 'string':
			return { argument: value, preferFloat: false }
	}
}

export function createOscActions(self: InstanceBaseExt<WingConfig>): CompanionActionDefinitions {
	const send = self.connection!.sendCommand.bind(self.connection)
	const logger = self.logger

	const actions: { [id in OscActionId]: CompanionActionWithCallback | undefined } = {
		[OscActionId.SendOsc]: {
			name: 'Send OSC',
			description: 'Send an OSC message to any console path, with or without an argument.',
			options: [
				getTextField('Path', 'path', '', 'The OSC path, e.g. /ch/1/fdr. It must start with /.'),
				{
					type: 'dropdown',
					label: 'Argument Type',
					id: 'type',
					default: 'auto',
					choices: [
						{ id: 'none', label: 'None (get)' },
						{ id: 'auto', label: 'Auto' },
						{ id: 'int', label: 'Integer' },
						{ id: 'float', label: 'Float' },
						{ id: 'string', label: 'String' },
					],
					tooltip: 'None asks the console for the value. Auto sends a number as a float and anything else as a string.',
				},
				{
					...getTextField('Value', 'value', ''),
					isVisibleExpression: `$(options:type) != 'none'`,
				},
			],
			callback: async (event) => {
				const path = getStringWithVariables(event, 'path').trim()
				if (!path.startsWith('/')) {
					logger?.warn(`Send OSC skipped: the path "${path}" does not start with /`)
					return
				}
				const type = getStringWithVariables(event, 'type', 'auto') as OscArgumentType
				const encoded = encodeOscArgument(type, getStringWithVariables(event, 'value'))
				if ('warning' in encoded) {
					logger?.warn(`Send OSC to ${path} skipped: ${encoded.warning}`)
					return
				}
				await send(path, encoded.argument, encoded.preferFloat)
			},
		},
	}

	return actions
}
