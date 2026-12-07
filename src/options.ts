export function optionToString(val: unknown): string {
	if (typeof val === 'string') return val
	if (typeof val === 'number' || typeof val === 'boolean') return val.toString()
	if (val === undefined || val === null) return ''
	return JSON.stringify(val)
}
