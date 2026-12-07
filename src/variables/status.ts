import type { ModelSpec } from '../models/types.js'
import type { VariableDefinition } from './index.js'
import type { VariableFormat } from './format.js'
import { IO } from '../commands/io.js'

const mainOrAlt: VariableFormat = (value) => {
	let isMain = false
	if (typeof value === 'number') {
		// Wing: 0=Main, 1=Alt
		isMain = value === 0
	} else if (typeof value === 'string') {
		const s = value.trim().toLowerCase()
		if (s === 'main') isMain = true
		else if (s === 'alt') isMain = false
		else if (s === '0') isMain = true
		else if (s === '1') isMain = false
		else {
			const n = Number.parseFloat(s)
			if (!Number.isNaN(n)) isMain = n === 0
		}
	}
	return isMain ? 'Main' : 'Alt'
}

export function getStatusVariables(_model: ModelSpec): VariableDefinition[] {
	const variables: VariableDefinition[] = []

	variables.push({ variableId: 'desk_ip', name: 'Desk IP Address' })
	variables.push({ variableId: 'desk_name', name: 'Desk Name' })
	variables.push({ variableId: 'main_alt_status', name: 'Global Main/Alt', path: IO.altSwitch, format: mainOrAlt })
	variables.push({ variableId: 'last_msg_received_timestamp', name: 'Last Message Received Timestamp' })
	variables.push({ variableId: 'last_msg_path', name: 'Last Message Path' })
	variables.push({ variableId: 'last_msg_value', name: 'Last Message Value' })

	return variables
}
