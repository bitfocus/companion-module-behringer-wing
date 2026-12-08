const STRIP_COUNTS = { ch: 40, aux: 8, bus: 16, main: 4, mtx: 8, dca: 16 } as const

export const TRIAL_PATHS: ReadonlySet<string> = new Set(
	Object.entries(STRIP_COUNTS).flatMap(([kind, count]) =>
		Array.from({ length: count }, (_, i) => {
			const strip = `/${kind}/${i + 1}`
			const plain = [`${strip}/mute`, `${strip}/fdr`]
			return kind === 'dca' ? plain : [...plain, `${strip}/$mute`, `${strip}/$fdr`]
		}).flat(),
	),
)

export const PROBE_PATH = '/$ctl/$stat/selidx'
