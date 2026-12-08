// No imports: the Emulator and the schema tools load this file as it is.

export type NodeType = 'node' | 'linf' | 'logf' | 'fdr' | 'int' | 'enum' | 'fenum' | 'string'

export const NODE_TYPES: readonly NodeType[] = ['node', 'linf', 'logf', 'fdr', 'int', 'enum', 'fenum', 'string']
export const UNITS: readonly string[] = ['', 'dB', '%', 'ms', 'Hz', 'm', 's', 'oct']
export const READ_ONLY_FLAG = 1 << 9

export interface NodeDefinition {
	parent: number
	id: number
	/** 0 for a named child that is not a Model Slot; a numbered child such as `/ch/1` has an empty name and its number here. */
	index: number
	name: string
	longname: string
	type: NodeType
	unit?: string
	readOnly: boolean
	min?: number
	max?: number
	steps?: number
	maxLength?: number
	/** A float enum's items are numbers. */
	items?: { item: string | number; longitem: string }[]
}

export const hex = (id: number): string => (id >>> 0).toString(16).padStart(8, '0')
