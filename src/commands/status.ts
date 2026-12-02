// eslint-disable-next-line @typescript-eslint/no-namespace
export namespace StatusCommands {
	export const Node = (): string => `/$stat`

	export function AesStatus(aes: string): string {
		return `${Node()}/${aes}/stat`
	}
}
