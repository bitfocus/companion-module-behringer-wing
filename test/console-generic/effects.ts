/**
 * What a set on a path does beyond changing a value. Only `set` may run unattended; the others need a person, and
 * `save` and `delete` also an explicit confirmation.
 */
export type Effect = 'set' | 'scene' | 'save' | 'delete' | 'media' | 'gpio'

const EFFECTS: readonly [RegExp, Effect][] = [
	[/^\/cards\/wlive\/\d+\/\$ctl\/(deletesession|deletemarker|formatsdcard)$/, 'delete'],
	[/^\/\$ctl\/cfg\/\$savenow$/, 'save'],
	[/^\/\$ctl\/lib\//, 'scene'],
	[/^\/cards\/wlive\/\d+\/\$ctl\//, 'media'],
	[/^\/(play|rec)\/\$action$/, 'media'],
	[/^\/\$ctl\/gpio\//, 'gpio'],
	// A path the list above does not know yet still never runs unattended when its name says it saves or deletes.
	[/(delete|format|erase|clear)[^/]*$/i, 'delete'],
	[/(save|store)[^/]*$/i, 'save'],
]

export function effectOf(path: string): Effect {
	return EFFECTS.find(([pattern]) => pattern.test(path))?.[1] ?? 'set'
}

export const mayRunUnattended = (path: string): boolean => effectOf(path) === 'set'
