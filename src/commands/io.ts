export const IO = {
	altSwitch: '/io/altsw',
	sourceParam: (group: string, index: number, param: string) => `/io/in/${group}/${index}/${param}`,
} as const
