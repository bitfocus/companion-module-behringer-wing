export const Player = {
	action: '/play/$action',
	activeState: '/play/$actstate',
	activeFile: '/play/$actfile',
	position: '/play/$pos',
	totalTime: '/play/$total',
	song: '/play/$song',
	album: '/play/$album',
	activePlaylist: '/play/$actlist',
	activePlaylistIndex: '/play/$actidx',
	repeat: '/play/repeat',
} as const

export const Recorder = {
	action: '/rec/$action',
	activeState: '/rec/$actstate',
	activeFile: '/rec/$actfile',
	time: '/rec/$time',
} as const
