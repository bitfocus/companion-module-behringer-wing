import type osc from 'osc'
import { stepDecimals } from './steps.ts'
import type { Definition, FloatDefinition, IntDefinition, Value } from './tree.ts'

/** The value as the console's ascii text, which is the field the module reads. Formats as a WING on FW 3.1.1 prints. */
export function formatAscii(definition: Definition, value: Value): string {
	if (definition.type === 'float' && typeof value === 'number') return formatFloat(definition, value)
	return String(reported(definition, value))
}

function formatFloat(definition: FloatDefinition, value: number): string {
	if (definition.scale === 'fader') return value <= definition.min ? '-oo' : value.toFixed(1)
	if (definition.unit === 'Hz') return value >= 1000 ? (value / 1000).toFixed(2).replace('.', 'k') : value.toFixed(1)
	let text: string
	if (definition.unit === 'dB') text = value.toFixed(1)
	else if (definition.scale === 'log') text = value.toFixed(2)
	else text = String(Number(value.toFixed(stepDecimals(definition))))
	const signed = definition.min < 0 && (definition.unit === 'dB' || definition.unit === undefined)
	return signed && Number(text) > 0 ? `+${text}` : text
}

/** The value in the console's own terms, as its ascii shows it and as `edit` and the state file take it. */
export function reported(definition: Definition, value: Value): Value {
	return definition.type === 'int' && definition.displayOffset ? Number(value) + definition.displayOffset : value
}

/** The int a Get or an event reports, one lower than the Set for the off-by-one params. */
function reportedInt(definition: IntDefinition, value: Value): number {
	return Number(value) + (definition.readOffset ?? 0)
}

/** The value scaled to 0..1 over the parameter's range; approximate for non-linear ranges. */
export function rawValue(definition: Definition, value: Value): number {
	if (definition.type === 'float' && typeof value === 'number') {
		if (definition.scale === 'fader') return faderRaw(value)
		if (definition.scale === 'log' && definition.min > 0) {
			return Math.log(value / definition.min) / Math.log(definition.max / definition.min)
		}
	}
	if ((definition.type === 'float' || definition.type === 'int') && typeof value === 'number') {
		const span = definition.max - definition.min
		return span === 0 ? 0 : (value - definition.min) / span
	}
	return 0
}

/** A piecewise-linear fader law in the shape of Behringer's consoles: 0 dB sits at 0.75, -90 dB and below at 0. */
function faderRaw(db: number): number {
	if (db >= -10) return Math.min((db + 30) / 40, 1)
	if (db >= -30) return (db + 50) / 80
	if (db >= -60) return (db + 70) / 160
	return Math.max((db + 90) / 480, 0)
}

/** The arguments of a Get reply in the console's shape for the parameter's type. */
export function getReplyArgs(definition: Definition, value: Value): osc.MetaArgument[] {
	const ascii: osc.MetaArgument = { type: 's', value: formatAscii(definition, value) }
	switch (definition.type) {
		case 'float':
			return [ascii, { type: 'f', value: rawValue(definition, value) }, { type: 'f', value: Number(value) }]
		case 'int':
			return [
				ascii,
				{ type: 'f', value: rawValue(definition, value) },
				{ type: 'i', value: reportedInt(definition, value) },
			]
		case 'string':
		case 'enum':
			return [ascii]
	}
}

/** The single native-typed argument of a Subscription change event. */
export function eventArgs(definition: Definition, value: Value): osc.MetaArgument[] {
	switch (definition.type) {
		case 'float':
			return [{ type: 'f', value: Number(value) }]
		case 'int':
			return [{ type: 'i', value: reportedInt(definition, value) }]
		case 'string':
		case 'enum':
			return [{ type: 's', value: String(value) }]
	}
}
