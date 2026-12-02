// eslint-disable-next-line @typescript-eslint/no-namespace
export namespace CardsCommands {
	export function Node(): string {
		return `/cards`
	}

	export function WLiveNode(): string {
		return `${Node()}/wlive`
	}

	export function WLiveSDLink(): string {
		return `${WLiveNode()}/sdlink`
	}

	export function WLiveActLink(): string {
		return `${WLiveNode()}/$actlink`
	}

	export function WLiveAutoIn(): string {
		return `${WLiveNode()}/autoin`
	}

	export function WLiveAutoStop(): string {
		return `${WLiveNode()}/auto_stop`
	}

	export function WLiveAutoPlay(): string {
		return `${WLiveNode()}/auto_play`
	}

	export function WLiveAutoRecord(): string {
		return `${WLiveNode()}/auto_rec`
	}

	export function WLiveCardNode(card: number): string {
		return `${WLiveNode()}/${card}`
	}

	export function WLiveCardControlNode(card: number): string {
		return `${WLiveCardNode(card)}/$ctl`
	}

	export function WLiveCardControl(card: number): string {
		return `${WLiveCardControlNode(card)}/control`
	}

	export function WLiveCardOpenSession(card: number): string {
		return `${WLiveCardControlNode(card)}/opensession`
	}

	export function WLiveCardEditMarker(card: number): string {
		return `${WLiveCardControlNode(card)}/editmarker`
	}

	export function WLiveCardGotoMarker(card: number): string {
		return `${WLiveCardControlNode(card)}/gotomarker`
	}

	export function WLiveCardDeleteMarker(card: number): string {
		return `${WLiveCardControlNode(card)}/deletemarker`
	}

	export function WLiveCardDeleteSession(card: number): string {
		return `${WLiveCardControlNode(card)}/deletesession`
	}

	export function WLiveCardTime(card: number): string {
		return `${WLiveCardControlNode(card)}/stime`
	}

	export function WLiveCardNameSession(card: number): string {
		return `${WLiveCardControlNode(card)}/namesession`
	}

	export function WLiveCardSetMarker(card: number): string {
		return `${WLiveCardControlNode(card)}/setmarker`
	}

	export function WLiveCardFormat(card: number): string {
		return `${WLiveCardControlNode(card)}/formatsdcard`
	}

	export function WLiveCardStatusNode(card: number): string {
		return `${WLiveCardNode(card)}/$stat`
	}

	export function WLiveCardState(card: number): string {
		return `${WLiveCardStatusNode(card)}/state`
	}

	export function WLiveCardETime(card: number): string {
		return `${WLiveCardStatusNode(card)}/etime`
	}

	export function WLiveCardSDFree(card: number): string {
		return `${WLiveCardStatusNode(card)}/sdfree`
	}

	export function WLiveCardSDSize(card: number): string {
		return `${WLiveCardStatusNode(card)}/sdsize`
	}

	export function WLiveCardSDState(card: number): string {
		return `${WLiveCardStatusNode(card)}/sdstate`
	}

	export function WLiveCardMarkerList(card: number): string {
		return `${WLiveCardStatusNode(card)}/markerlist`
	}

	export function WLiveCardSessions(card: number): string {
		return `${WLiveCardStatusNode(card)}/sessions`
	}

	export function WLiveCardMarkers(card: number): string {
		return `${WLiveCardStatusNode(card)}/markers`
	}

	export function WLiveCardSessionLength(card: number): string {
		return `${WLiveCardStatusNode(card)}/sessionlen`
	}

	export function WLiveCardSessionPosition(card: number): string {
		return `${WLiveCardStatusNode(card)}/sessionpos`
	}

	export function WLiveCardMarkerPosition(card: number): string {
		return `${WLiveCardStatusNode(card)}/markerpos`
	}
}
