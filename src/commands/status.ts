// eslint-disable-next-line @typescript-eslint/no-namespace
export namespace StatusCommands {
	export function AesStatus(aes: string): string {
		return `/$stat/${aes}/stat`
	}
}
