import type { VariableDefinition } from './index.js'
import { ConfigurationCommands } from '../commands/config.js'
import { level } from './format.js'

const MONITOR_LABELS = { 1: 'Phones', 2: 'Speakers' } as const

export function getMonitorVariables(): VariableDefinition[] {
	return ConfigurationCommands.MONITOR_NODES.map((monitor) => ({
		variableId: `mon${monitor}_level`,
		name: `Monitor ${monitor} (${MONITOR_LABELS[monitor]}) Level`,
		path: ConfigurationCommands.MonitorReadLevel(monitor),
		format: level,
	}))
}
