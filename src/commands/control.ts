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

export const Desk = {
	saveNow: '/$ctl/cfg/$savenow',
	sendsOnFader: '/$ctl/$stat/sof',
	selectedIndex: '/$ctl/$stat/selidx',
} as const

export const Library = {
	node: '/$ctl/lib',
	scenes: '/$ctl/lib/$scenes',
	activeSceneIndex: '/$ctl/lib/$actidx',
	activeSceneName: '/$ctl/lib/$active',
	activeShowName: '/$ctl/lib/$actshow',
	action: '/$ctl/lib/$action',
	sceneSelectionIndex: '/$ctl/lib/$actionidx',
} as const

export const Lights = {
	buttons: '/$ctl/cfg/lights/btns',
	leds: '/$ctl/cfg/lights/leds',
	meters: '/$ctl/cfg/lights/meters',
	colorLeds: '/$ctl/cfg/lights/rgbleds',
	channelLcds: '/$ctl/cfg/lights/chlcds',
	channelLcdContrast: '/$ctl/cfg/lights/chlcdctr',
	channelStrip: '/$ctl/cfg/lights/chedit',
	touchscreen: '/$ctl/cfg/lights/main',
	underConsole: '/$ctl/cfg/lights/glow',
	patchPanel: '/$ctl/cfg/lights/patch',
	lamp: '/$ctl/cfg/lights/lamp',
} as const
