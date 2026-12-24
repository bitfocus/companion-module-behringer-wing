import type { Protocol } from '../../src/config.ts'
import type { ConsoleModule } from '../console/console-module.ts'
import type { NativeClient } from '../console/native-client.ts'
import type { WingClient } from '../console/wing-client.ts'
import type { Plan } from './plan.ts'
import type { Outcome, Reporter } from './reporter.ts'

export type Section = 'startup' | 'sweep' | 'actions' | 'feedbacks' | 'logic' | 'timing' | 'restore' | 'attended'

export interface CheckResult {
	/** The class (`A3`, `F6`), the timing metric (`T1`) or the case name. */
	id: string
	section: Section
	protocol: Protocol
	outcome: Outcome
	key?: string
	/** Every class a direct press proved, `key` among them. */
	keys?: string[]
	actionId?: string
	feedbackId?: string
	path?: string
	want?: string
	got?: string
	note?: string
	ms?: number
	/** The sweep's paths without an answer or with one that does not fit the schema. */
	paths?: string[]
}

/** What an unattended check gets. It has no way to ask a person anything: there is no prompt and no stdin here. */
export interface AutoCtx {
	readonly protocol: Protocol
	/** The target is the WING Emulator, whose known gaps are reported, not failed. */
	readonly emulator: boolean
	readonly plan: Plan
	readonly module: ConsoleModule
	readonly client: WingClient
	readonly native: NativeClient
	readonly reporter: Reporter
	/**
	 * The addresses the module may set during the current check; everything else it sends as a set is blocked.
	 * @throws for a path the snapshot does not cover: `remember` it first
	 */
	allow(paths: readonly string[]): void
	/** Whether the module or the runner would drop a set on `path`: it is not in the snapshot, or it is no plain set. */
	refuses(path: string): boolean
	/** Adds paths and their strips to the snapshot, before a check sets them. */
	remember(paths: readonly string[]): Promise<void>
	/** Leaves whose restore failed earlier in the run; a check that would touch one is skipped. */
	readonly quarantined: ReadonlySet<string>
}

export interface UnattendedCheck {
	kind: 'unattended'
	name: string
	run(ctx: AutoCtx): Promise<CheckResult[]>
}

export type Needs = 'media' | 'cable' | 'gpio' | 'signal' | 'desk' | 'companion-ui' | 'scene' | 'save' | 'delete'

export type Answer = 'done' | 'skip' | 'skip-group' | 'timeout'

/** `y`: only y or yes answers `done`. `typed`: only that exact text does, for a check that deletes. */
export type Confirm = 'y' | { typed: string }

export interface PersonCtx extends AutoCtx {
	/**
	 * Shows what to do and what the step checks; resolves with the person's answer or after the timeout. With
	 * `confirm`, any other answer than the one it asks for skips.
	 */
	prompt(todo: string, checks: string, confirm?: Confirm): Promise<Answer>
	/** Resolves true once `predicate` holds, false on timeout. A long wait shows its progress with `seen`. */
	waitFor(predicate: () => boolean | Promise<boolean>, timeoutMs?: number, seen?: () => string): Promise<boolean>
}

export interface AttendedCheck {
	kind: 'attended'
	name: string
	needs: Needs
	/** The physical setup the group shares, shown once per group. */
	setup: string
	run(ctx: PersonCtx): Promise<CheckResult[]>
}

/** The order the attended session works through, so each physical step happens once; deletes come last. */
export const NEEDS_ORDER: readonly Needs[] = [
	'media',
	'cable',
	'gpio',
	'signal',
	'desk',
	'companion-ui',
	'scene',
	'save',
	'delete',
]
