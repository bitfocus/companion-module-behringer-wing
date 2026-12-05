import { parseArgs } from 'node:util'
import { MODELS, type Model } from '../index.ts'

export interface Flags {
	model: Model
	host: string
	port: number
	nativePort: number
	stateFile?: string
}

/** The REPL's startup flags. Throws with a message for the terminal on anything it cannot use. */
export function parseFlags(argv: string[]): Flags {
	const { values } = parseArgs({
		args: argv,
		options: {
			model: { type: 'string', default: 'compact' },
			state: { type: 'string' },
			host: { type: 'string', default: '127.0.0.1' },
			port: { type: 'string', default: '2223' },
			'native-port': { type: 'string', default: '2222' },
		},
		strict: true,
		allowPositionals: false,
	})
	const model = MODELS.find((m) => m === values.model)
	if (!model) throw new Error(`--model must be ${MODELS.slice(0, -1).join(', ')} or ${MODELS.at(-1)}`)
	const port = portFlag('--port', values.port)
	const nativePort = portFlag('--native-port', values['native-port'])
	return { model, host: values.host, port, nativePort, ...(values.state !== undefined && { stateFile: values.state }) }
}

function portFlag(name: string, text: string): number {
	const port = Number(text)
	if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error(`${name} must be a number from 1 to 65535`)
	return port
}
