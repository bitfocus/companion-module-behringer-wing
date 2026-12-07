import type { VariableDefinition } from './index.js'
import { asIs, durationVariables, type VariableFormat } from './format.js'
import * as Commands from '../commands/index.js'
import { WLive } from '../commands/cards.js'

const cardState: VariableFormat = (value) => (value === 'PPAUSE' ? 'PAUSE' : value)

export function getWliveVariables(): VariableDefinition[] {
	const variables: VariableDefinition[] = []
	const Cards = Commands.Cards

	variables.push({
		variableId: 'wlive_link_status',
		name: 'Wing Live SD Cards Link Status',
		path: [WLive.actLink, WLive.sdLink],
		format: asIs,
	})

	for (let card = 1; card <= 2; card++) {
		const add = (id: string, name: string, path: string, format: VariableFormat = asIs) =>
			variables.push({ variableId: `wlive_${card}_${id}`, name: `Wing Live Card ${card} ${name}`, path, format })
		const time = (id: string, name: string, path: string) =>
			variables.push(...durationVariables(`wlive_${card}_${id}`, `Wing Live Card ${card} ${name}`, path, 'ms'))

		add('state', 'State', Cards.WLiveCardState(card), cardState)
		add('sdstate', 'SD State', Cards.WLiveCardSDState(card))
		add('sdsize', 'SD Size (GB)', Cards.WLiveCardSDSize(card))
		add('marker_total', 'Total Markers', Cards.WLiveCardMarkers(card))
		add('marker_current', 'Current Marker', Cards.WLiveCardMarkerPosition(card))
		add('session_total', 'Total Sessions', Cards.WLiveCardSessions(card))
		add('session_current', 'Current Session', Cards.WLiveCardSessionPosition(card))
		add('marker_time', 'Marker Time (hh:mm:ss.ss)', Cards.WLiveCardMarkerList(card))
		time('session_len', 'Session Length', Cards.WLiveCardSessionLength(card))
		time('pos', 'Position', Cards.WLiveCardETime(card))
		time('sdfree', 'Free Space', Cards.WLiveCardSDFree(card))
	}

	return variables
}
