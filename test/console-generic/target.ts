import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import type { Protocol } from '../../src/config.ts'
import { startEmulator, type StartupState } from '../../emulator/src/index.ts'
import type { Identity } from '../console/snapshot.ts'

export interface Target {
	host: string
	oscPort: number
	nativePort: number
	emulator: boolean
	companion: string
	stop(): Promise<void>
}

export function companionVersion(emulator: boolean, env: NodeJS.ProcessEnv = process.env): string {
	if (emulator) return 'emulator'
	const version = env.COMPANION_VERSION?.trim()
	if (!version)
		throw new Error(
			'Set COMPANION_VERSION to the version of the Companion that runs this module against the console, e.g. COMPANION_VERSION=5.1.3.',
		)
	return version
}

/** `WING_HOST=emulator` starts a WING Emulator in this process on free ports; any other value is a console's address. */
export async function openTarget(emulatorState?: StartupState): Promise<Target> {
	const host = process.env.WING_HOST
	if (!host)
		throw new Error('Set WING_HOST to the console address, or to `emulator` for a run against the WING Emulator.')
	if (host !== 'emulator')
		return {
			host,
			oscPort: 2223,
			nativePort: 2222,
			emulator: false,
			companion: companionVersion(false),
			stop: async () => {},
		}
	const emulator = await startEmulator({ model: 'compact', port: 0, nativePort: 0, state: emulatorState })
	return {
		host: '127.0.0.1',
		oscPort: emulator.port,
		nativePort: emulator.nativePort,
		emulator: true,
		companion: companionVersion(true),
		stop: async () => emulator.stop(),
	}
}

export function protocols(): Protocol[] {
	const value = process.env.WING_PROTOCOL ?? 'both'
	if (value === 'both') return ['osc', 'native']
	if (value !== 'osc' && value !== 'native') throw new Error(`WING_PROTOCOL must be osc, native or both, not ${value}`)
	return [value]
}

export interface Combination {
	console: { model: string; firmware: string; name: string }
	/** `emulator` for a run against the WING Emulator. */
	companion: { version: string }
	module: { version: string; commit: string; dirty: boolean }
	host: { kind: 'fake-host'; companionModuleBase: string; node: string }
	suite: { kind: 'generic'; classes: string }
}

const ROOT = fileURLToPath(new URL('../..', import.meta.url))

const RECORD_PATH = 'docs/console-verification'

function git(args: string[]): string {
	return execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' }).trim()
}

const MODEL_NAMES: Record<string, string> = {
	'wing-compact': 'Compact',
	'wing-rack': 'Rack',
	'ngc-full': 'Full',
	'wing-full': 'Full',
}

export function modelName(identityModel: string): string {
	return MODEL_NAMES[identityModel] ?? identityModel
}

export function combination(identity: Identity, classes: string, companion: string): Combination {
	const pkg = JSON.parse(readFileSync(`${ROOT}/package.json`, 'utf8')) as { version: string }
	const base = JSON.parse(readFileSync(`${ROOT}/node_modules/@companion-module/base/package.json`, 'utf8')) as {
		version: string
	}
	return {
		console: { model: modelName(identity.model), firmware: identity.firmware, name: identity.name },
		companion: { version: companion },
		module: {
			version: pkg.version,
			commit: git(['rev-parse', '--short', 'HEAD']),
			// The record a run writes is no change to the code under test, so a second run after it still records.
			dirty: git(['status', '--porcelain', '--', '.', `:(exclude)${RECORD_PATH}`]) !== '',
		},
		host: { kind: 'fake-host', companionModuleBase: base.version, node: process.versions.node },
		suite: { kind: 'generic', classes },
	}
}

export function describeCombination(c: Combination): string {
	return `Companion ${c.companion.version} · module ${c.module.version}@${c.module.commit}${c.module.dirty ? '*' : ''} · fake host (base ${c.host.companionModuleBase}, node ${c.host.node})`
}
