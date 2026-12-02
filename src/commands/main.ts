// eslint-disable-next-line @typescript-eslint/no-namespace
export namespace MainCommands {
	export function Node(main: number): string {
		return `/main/${main}`
	}

	export function Color(main: number): string {
		return `${Node(main)}/col`
	}

	export function RealColor(main: number): string {
		return `${Node(main)}/$col`
	}

	export function Name(main: number): string {
		return `${Node(main)}/name`
	}

	export function RealName(main: number): string {
		return `${Node(main)}/$name`
	}

	export function Icon(main: number): string {
		return `${Node(main)}/icon`
	}

	export function ScribbleLight(main: number): string {
		return `${Node(main)}/led`
	}

	export function Mute(main: number): string {
		return `${Node(main)}/mute`
	}

	export function EffectiveMute(main: number): string {
		return `${Node(main)}/$mute`
	}

	export function Fader(main: number): string {
		return `${Node(main)}/fdr`
	}

	export function EffectiveFader(main: number): string {
		return `${Node(main)}/$fdr`
	}

	export function Pan(main: number): string {
		return `${Node(main)}/pan`
	}

	export function Solo(main: number): string {
		return `${Node(main)}/$solo`
	}

	export function MatrixSendNode(main: number, matrix: number): string {
		return `${Node(main)}/send/MX${matrix}`
	}

	export function MatrixSendOn(main: number, matrix: number): string {
		return `${MatrixSendNode(main, matrix)}/on`
	}

	export function MatrixSendLevel(main: number, matrix: number): string {
		return `${MatrixSendNode(main, matrix)}/lvl`
	}

	export function DelayNode(main: number): string {
		return `${Node(main)}/dly`
	}

	export function DelayOn(main: number): string {
		return `${DelayNode(main)}/on`
	}

	export function DelayMode(main: number): string {
		return `${DelayNode(main)}/mode`
	}

	export function DelayAmount(main: number): string {
		return `${DelayNode(main)}/dly`
	}

	export function EqNode(main: number): string {
		return `${Node(main)}/eq`
	}

	export function EqOn(main: number): string {
		return `${EqNode(main)}/on`
	}

	export function EqBand(main: number, band: string, parameter: string): string {
		return `${EqNode(main)}/${band}${parameter}`
	}

	export function DynamicsNode(main: number): string {
		return `${Node(main)}/dyn`
	}

	export function DynamicsOn(main: number): string {
		return `${DynamicsNode(main)}/on`
	}

	export function PreInsertNode(main: number): string {
		return `${Node(main)}/preins`
	}

	export function PreInsertOn(main: number): string {
		return `${PreInsertNode(main)}/on`
	}

	export function PostInsertNode(main: number): string {
		return `${Node(main)}/postins`
	}

	export function PostInsertOn(main: number): string {
		return `${PostInsertNode(main)}/on`
	}
}
