import { clearUnrestored, loadSnapshot, refuseReadOnly, restoreSnapshot, unrestoredSnapshot } from './snapshot.ts'
import { WingClient } from './wing-client.ts'

const file = process.argv[2] ?? unrestoredSnapshot()
if (file) {
	const snapshot = loadSnapshot(file)
	const host = process.env.WING_HOST ?? snapshot.host
	console.log(`Restoring ${snapshot.leaves.length} paths from ${file} on ${host}. Stop every module instance first.`)
	const client = await WingClient.open(host)
	const dropped = refuseReadOnly(client, snapshot)
	const outcome = await restoreSnapshot(client, snapshot, true)
	await client.close()
	if (dropped.length > 0) console.error(`Left alone, as read-only: ${[...new Set(dropped)].join(', ')}`)
	if (outcome.ok) {
		clearUnrestored()
		console.log(`Restored and read back (${outcome.setsSent} sets).`)
	} else {
		for (const u of outcome.unrestored) console.error(`NOT RESTORED ${u.path}: want ${u.expected}, got ${u.actual}`)
		process.exitCode = 1
	}
} else {
	console.log('No unrestored snapshot. Pass a snapshot file to restore it anyway.')
}
