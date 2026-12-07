import type { ModelSpec } from '../models/types.js'
import type { VariableDefinition } from './index.js'
import type { VariableFormat } from './format.js'
import { Desk, Library } from '../commands/control.js'
import { getStringFromStripIndex, getStripIndexFromSelidx } from '../actions/utils.js'

const text: VariableFormat = (value) => String(value)
const showName: VariableFormat = (value) => String(value).match(/([^/\\]+)(?=\.show$)/)?.[1] ?? 'N/A'
const sceneParts = (value: string | number) => String(value).match(/([^/\\]+)[/\\]([^/\\]+)\..*$/)
const sceneName: VariableFormat = (value) => sceneParts(value)?.[2] ?? 'N/A'
const sceneFolder: VariableFormat = (value) => sceneParts(value)?.[1] ?? 'N/A'

const sceneNumber = (offset: -1 | 0 | 1): VariableFormat => {
	return (value) => {
		const index = Number(value)
		if (offset === -1) return index > 0 ? index - 1 : index
		return index + offset
	}
}

// An int from the console counts from 0 instead of -1
const sofIndex = (value: string | number, type?: string) => Number(value) - (type === 'i' ? 1 : 0)
const selIndex = (value: string | number, type?: string) => getStripIndexFromSelidx({ type, value })

export function getShowControlVariables(model: ModelSpec): VariableDefinition[] {
	const variables: VariableDefinition[] = []

	variables.push({
		variableId: 'active_show_name',
		name: 'Active Show Name',
		path: Library.activeShowName,
		format: showName,
	})
	variables.push({
		variableId: 'active_show_path',
		name: 'Active Show Path',
		path: Library.activeShowName,
		format: text,
	})
	const scene = Library.activeSceneIndex
	variables.push({
		variableId: 'previous_scene_number',
		name: 'Previous Scene Number',
		path: scene,
		format: sceneNumber(-1),
	})
	variables.push({
		variableId: 'active_scene_number',
		name: 'Active Scene Number',
		path: scene,
		format: sceneNumber(0),
	})
	variables.push({ variableId: 'next_scene_number', name: 'Next Scene Number', path: scene, format: sceneNumber(1) })
	variables.push({ variableId: 'previous_scene_name', name: 'Previous Scene Name' })
	variables.push({
		variableId: 'active_scene_name',
		name: 'Active Scene Name',
		path: Library.activeSceneName,
		format: sceneName,
	})
	variables.push({ variableId: 'next_scene_name', name: 'Next Scene Name' })
	variables.push({
		variableId: 'active_scene_folder',
		name: 'Active Scene Folder',
		path: Library.activeSceneName,
		format: sceneFolder,
	})

	variables.push({
		variableId: 'sof_mode_index',
		name: 'Sends on Fader Mode Index',
		path: Desk.sendsOnFader,
		format: sofIndex,
	})
	variables.push({
		variableId: 'sof_mode_string',
		name: 'Sends on Fader Channel String',
		path: Desk.sendsOnFader,
		format: (value, type) => getStringFromStripIndex(model, sofIndex(value, type)),
	})
	variables.push({
		variableId: 'sel_index',
		name: 'Selected Channel Strip Index',
		path: Desk.selectedIndex,
		format: selIndex,
	})
	variables.push({
		variableId: 'sel_string',
		name: 'Selected Channel Strip String',
		path: Desk.selectedIndex,
		format: (value, type) => getStringFromStripIndex(model, selIndex(value, type)),
	})

	return variables
}
