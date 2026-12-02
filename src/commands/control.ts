// eslint-disable-next-line @typescript-eslint/no-namespace
export namespace ControlCommands {
	export function GpioNode(gpio: number): string {
		return `/$ctl/gpio/${gpio}`
	}

	export function GpioMode(gpio: number): string {
		return `${GpioNode(gpio)}/mode`
	}

	export function GpioState(gpio: number): string {
		return `${GpioNode(gpio)}/gpstate`
	}

	export function GpioReadState(gpio: number): string {
		return `${GpioNode(gpio)}/$state`
	}
}
