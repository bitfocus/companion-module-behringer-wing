import { WingClient } from '../console/wing-client.ts'
import { guardRunner } from './guard.ts'
import { restoreLocal } from './restore.ts'
import { clearUnrestored, covers, genericUnrestored, loadSnapshot } from './snapshot.ts'

const file = process.argv[2] ?? genericUnrestored()
if (file) {
	const snapshot = loadSnapshot(file)
	const host = process.env.WING_HOST ?? snapshot.host
	const port = Number(process.env.WING_OSC_PORT ?? 2223)
	console.log(`Restoring ${snapshot.leaves.length} leaves from ${file} on ${host}. Stop every module instance first.`)
	const client = await WingClient.open(host, port)
	const guard = guardRunner(client, undefined, (path) => covers(snapshot, path))
	const outcome = await restoreLocal(client, snapshot)
	await client.close()
	if (guard.refused.length > 0) console.error(`Left alone, not a plain set: ${[...new Set(guard.refused)].join(', ')}`)
	if (outcome.ok) {
		clearUnrestored()
		console.log(`Restored and read back (${outcome.setsSent} sets).`)
	} else {
		for (const u of outcome.quarantined) console.error(`NOT RESTORED ${u.path}: want ${u.expected}, got ${u.actual}`)
		process.exitCode = 1
	}
} else {
	console.log('No unrestored generic snapshot. Pass a snapshot file to restore it anyway.')
}
