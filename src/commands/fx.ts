// eslint-disable-next-line @typescript-eslint/no-namespace
export namespace FxCommands {
	export function Node(fx: number): string {
		return `/fx/${fx}`
	}

	export function Model(fx: number): string {
		return `${Node(fx)}/mdl`
	}

	export function Time(fx: number): string {
		return `${Node(fx)}/time`
	}
}
