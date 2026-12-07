import type { VariableDefinition } from './index.js'
import { asIs, durationVariables } from './format.js'
import { Player, Recorder } from '../commands/usbplayer.js'

export function getUsbVariables(): VariableDefinition[] {
	const variables: VariableDefinition[] = []

	const time = (id: string, name: string, path: string) => variables.push(...durationVariables(id, name, path, 's'))

	time('usb_record_time', 'USB Record Time', Recorder.time)
	variables.push({
		variableId: 'usb_record_path',
		name: 'USB Record File Path',
		path: Recorder.activeFile,
		format: asIs,
	})
	variables.push({ variableId: 'usb_record_state', name: 'USB Record State', path: Recorder.activeState, format: asIs })

	time('usb_play_pos', 'USB Player Position', Player.position)
	time('usb_play_total', 'USB Player File Length', Player.totalTime)
	variables.push({ variableId: 'usb_play_path', name: 'USB Player File Path', path: Player.activeFile, format: asIs })
	variables.push({ variableId: 'usb_play_state', name: 'USB Player State', path: Player.activeState, format: asIs })
	variables.push({ variableId: 'usb_play_name', name: 'USB Player File Name', path: Player.song, format: asIs })
	variables.push({
		variableId: 'usb_play_directory',
		name: 'USB Player File Directory',
		path: Player.album,
		format: asIs,
	})
	variables.push({
		variableId: 'usb_play_playlist',
		name: 'USB Player Active Playlist',
		path: Player.activePlaylist,
		format: asIs,
	})
	variables.push({
		variableId: 'usb_play_playlist_index',
		name: 'USB Player Playlist Index',
		path: Player.activePlaylistIndex,
		format: asIs,
	})
	variables.push({
		variableId: 'usb_play_repeat',
		name: 'USB Player Repeat Playlist',
		path: Player.repeat,
		format: asIs,
	})

	return variables
}
