import type { Plan } from './plan.ts'
import type { Out } from './reporter.ts'
import type { RunFile } from './session.ts'

export function recordRun(run: RunFile, _plan: Plan, out: Out): void {
	if (run.emulator) out.write('  record: not written (a run against the Emulator never is)\n')
}
