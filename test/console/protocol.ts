import type { Protocol } from '../../src/config.ts'

export function consoleProtocol(): Protocol {
	const value = process.env.WING_PROTOCOL ?? 'osc'
	if (value !== 'osc' && value !== 'native') throw new Error(`WING_PROTOCOL must be osc or native, not ${value}`)
	return value
}
