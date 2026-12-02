// eslint-disable-next-line @typescript-eslint/no-namespace
export namespace ChannelCommands {
	export function Node(channel: number): string {
		return `/ch/${channel}`
	}

	export function InputNode(channel: number): string {
		return `${Node(channel)}/in`
	}

	export function InputSetNode(channel: number): string {
		return `${InputNode(channel)}/set`
	}

	export function InputAutoSourceSwitch(channel: number): string {
		return `${InputSetNode(channel)}/srcauto`
	}

	export function InputAltSource(channel: number): string {
		return `${InputSetNode(channel)}/altsrc`
	}

	export function InputGain(channel: number): string {
		return `${InputSetNode(channel)}/$g`
	}

	export function InputPhantomPower(channel: number): string {
		return `${InputSetNode(channel)}/$vph`
	}

	export function DelayOn(channel: number): string {
		return `${InputSetNode(channel)}/dlyon`
	}

	export function DelayMode(channel: number): string {
		return `${InputSetNode(channel)}/dlymode`
	}

	export function DelayAmount(channel: number): string {
		return `${InputSetNode(channel)}/dly`
	}

	export function InputConnectionNode(channel: number): string {
		return `${InputNode(channel)}/conn`
	}

	export function MainInputConnectionGroup(channel: number): string {
		return `${InputConnectionNode(channel)}/grp`
	}

	export function MainInputConnectionIndex(channel: number): string {
		return `${InputConnectionNode(channel)}/in`
	}

	export function AltInputConnectionGroup(channel: number): string {
		return `${InputConnectionNode(channel)}/altgrp`
	}

	export function AltInputConnectionIndex(channel: number): string {
		return `${InputConnectionNode(channel)}/altin`
	}

	export function FilterNode(channel: number): string {
		return `${Node(channel)}/flt`
	}

	export function FilterModel(channel: number): string {
		return `${FilterNode(channel)}/mdl`
	}

	export function Color(channel: number): string {
		return `${Node(channel)}/col`
	}

	export function RealColor(channel: number): string {
		return `${Node(channel)}/$col`
	}

	export function Name(channel: number): string {
		return `${Node(channel)}/name`
	}

	export function RealName(channel: number): string {
		return `${Node(channel)}/$name`
	}

	export function Icon(channel: number): string {
		return `${Node(channel)}/icon`
	}

	export function ScribbleLight(channel: number): string {
		return `${Node(channel)}/led`
	}

	export function Mute(channel: number): string {
		return `${Node(channel)}/mute`
	}

	export function EffectiveMute(channel: number): string {
		return `${Node(channel)}/$mute`
	}

	export function Fader(channel: number): string {
		return `${Node(channel)}/fdr`
	}

	export function EffectiveFader(channel: number): string {
		return `${Node(channel)}/$fdr`
	}

	export function Pan(channel: number): string {
		return `${Node(channel)}/pan`
	}

	export function Solo(channel: number): string {
		return `${Node(channel)}/$solo`
	}

	export function ProcessOrder(channel: number): string {
		return `${Node(channel)}/proc`
	}

	export function PreInsertNode(channel: number): string {
		return `${Node(channel)}/preins`
	}

	export function PreInsertOn(channel: number): string {
		return `${PreInsertNode(channel)}/on`
	}

	export function MainNode(channel: number, main: number): string {
		return `${Node(channel)}/main/${main}`
	}

	export function MainSendOn(channel: number, main: number): string {
		return `${MainNode(channel, main)}/on`
	}

	export function MainSendLevel(channel: number, main: number): string {
		return `${MainNode(channel, main)}/lvl`
	}

	export function SendNode(channel: number, send: number): string {
		return `${Node(channel)}/send/${send}`
	}

	export function SendOn(channel: number, send: number): string {
		return `${SendNode(channel, send)}/on`
	}

	export function SendLevel(channel: number, send: number): string {
		return `${SendNode(channel, send)}/lvl`
	}

	export function SendPan(channel: number, send: number): string {
		return `${SendNode(channel, send)}/pan`
	}

	export function MatrixSendNode(channel: number, mtx: number): string {
		return `${Node(channel)}/send/MX${mtx}`
	}

	export function MatrixSendOn(channel: number, mtx: number): string {
		return `${MatrixSendNode(channel, mtx)}/on`
	}

	export function MatrixSendLevel(channel: number, mtx: number): string {
		return `${MatrixSendNode(channel, mtx)}/lvl`
	}
	export function MatrixSendPan(channel: number, mtx: number): string {
		return `${MatrixSendNode(channel, mtx)}/pan`
	}

	export function PostInsertNode(channel: number): string {
		return `${Node(channel)}/postins`
	}

	export function PostInsertOn(channel: number): string {
		return `${PostInsertNode(channel)}/on`
	}

	export function GateNode(channel: number): string {
		return `${Node(channel)}/gate`
	}

	export function GateOn(channel: number): string {
		return `${GateNode(channel)}/on`
	}

	export function EqNode(channel: number): string {
		return `${Node(channel)}/eq`
	}

	export function EqOn(channel: number): string {
		return `${EqNode(channel)}/on`
	}

	export function EqBand(channel: number, band: string, parameter: string): string {
		return `${EqNode(channel)}/${band}${parameter}`
	}

	export function EqModel(channel: number): string {
		return `${EqNode(channel)}/mdl`
	}

	export function DynamicsNode(channel: number): string {
		return `${Node(channel)}/dyn`
	}

	export function DynamicsOn(channel: number): string {
		return `${DynamicsNode(channel)}/on`
	}
}
