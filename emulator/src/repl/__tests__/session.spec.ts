import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { readStateFile, startEmulator, type Emulator } from '../../index.ts'
import { connectClient, type TestClient } from '../../__tests__/client.ts'
import { createSession, type Session } from '../session.ts'

let emulator: Emulator
let session: Session
let printed: string[]

beforeEach(async () => {
	emulator = await startEmulator()
	printed = []
	session = createSession(emulator, (line) => printed.push(line))
})

afterEach(async () => {
	session.dispose()
	await emulator.stop()
})

/** Runs a command and returns what it printed, leaving `printed` empty for the live print that follows. */
function run(line: string): string[] {
	printed = []
	session.run(line)
	const output = printed
	printed = []
	return output
}

/** A live-print line without its time and arguments, with the peer column's padding collapsed. */
const brief = (line: string): string => line.slice(13).split(' ,')[0].replace(/ +/g, ' ')

/** A client that has sent each address and been answered, so the log holds both directions. */
async function traffic(addresses: string[]): Promise<TestClient> {
	const client = await connectClient(emulator.port)
	for (const address of addresses) {
		const logged = emulator.waitFor({ address, direction: 'in' })
		client.send(address)
		await logged
	}
	return client
}

describe('get', () => {
	test('prints the ascii text and the raw value', () => {
		emulator.edit('/ch/1/fdr', '0')

		expect(run('get /ch/1/fdr')).toEqual(['0.0  (raw 0.75)'])
	})

	test('explains a node or an unknown path', () => {
		expect(run('get /ch/1')).toEqual(['/ch/1 is a node; ls /ch/1 lists it'])
		expect(run('get /ch/1/nope')).toEqual(['Unknown path /ch/1/nope'])
	})
})

describe('set', () => {
	test('changes the value and prints what was stored', () => {
		expect(run('set /ch/1/eq/mdl soul')).toEqual(['/ch/1/eq/mdl = SOUL'])
		expect(emulator.get('/ch/1/eq/mdl').ascii).toBe('SOUL')
	})

	test('says when the value was clamped', () => {
		expect(run('set /ch/1/fdr 20')).toEqual(['/ch/1/fdr = 10.0 (clamped into range)'])
	})

	test('says why a value was rejected', () => {
		expect(run('set /ch/1/eq/mdl NOPE')).toEqual(['/ch/1/eq/mdl does not accept "NOPE"'])
		expect(run('set /ch/1 1')).toEqual(['Unknown path /ch/1'])
	})

	test.each(['/$ctl/$stat/selidx', '/$ctl/$stat/chsetuptab'])('takes %s in the terms get shows', (path) => {
		expect(run(`set ${path} 2`)).toEqual([`${path} = 2`])
		expect(run(`get ${path}`)[0]).toMatch(/^2 /)
	})

	test('sends a change event to the holder, like a protocol Set', async () => {
		const holder = await traffic(['/*S'])

		run('set /ch/1/mute 1')

		expect(await holder.next()).toEqual({ address: '/ch/1/mute', args: [{ type: 'i', value: 1 }] })
		await holder.close()
	})
})

describe('ls', () => {
	test('lists nodes with a slash and leaves with their value', () => {
		emulator.edit('/ch/1/name', 'Vox')

		const lines = run('ls /ch/1')

		expect(lines).toContain('eq/')
		expect(lines).toContainEqual(expect.stringMatching(/^name +Vox$/))
		expect(lines).toContainEqual(expect.stringMatching(/^fdr +0.0$/))
	})

	test('lists the top level without an argument', () => {
		expect(run('ls')).toContain('ch/')
	})

	test('explains a leaf or an unknown path', () => {
		expect(run('ls /ch/1/fdr')).toEqual(['/ch/1/fdr is a parameter; get /ch/1/fdr reads it'])
		expect(run('ls /nope')).toEqual(['Unknown path /nope'])
	})
})

describe('reset and save', () => {
	test('reset returns to the startup state', () => {
		run('set /ch/1/fdr -6')

		expect(run('reset')).toEqual(['Values are back at the startup state'])
		expect(emulator.get('/ch/1/fdr').ascii).toBe('0.0')
	})

	test('save writes a state file that loads back', async () => {
		const file = join(mkdtempSync(join(tmpdir(), 'wing-save-')), 'show.json')
		run('set /ch/1/fdr -6')
		run('set /ch/1/name Lead Vox')

		expect(run(`save ${file}`)).toEqual([`Saved 2 values to ${file}`])

		const reloaded = await startEmulator({ state: readStateFile(file) })
		expect(reloaded.get('/ch/1/fdr').ascii).toBe('-6.0')
		expect(reloaded.get('/ch/1/name').ascii).toBe('Lead Vox')
		await reloaded.stop()
	})

	test('save writes values in the terms get shows, and they load back the same', async () => {
		const file = join(mkdtempSync(join(tmpdir(), 'wing-save-')), 'show.json')
		run('set /$ctl/$stat/selidx 4')
		run(`save ${file}`)

		expect(readStateFile(file)).toEqual({ '/$ctl/$stat/selidx': 4 })
		const reloaded = await startEmulator({ state: readStateFile(file) })
		expect(reloaded.get('/$ctl/$stat/selidx').ascii).toBe('4')
		await reloaded.stop()
	})

	test('save reports a file it cannot write', () => {
		expect(run('save /nonexistent-dir/show.json')[0]).toMatch(/^Cannot save \/nonexistent-dir\/show.json: /)
	})
})

describe('live print', () => {
	test('prints each message in both directions, hiding /? and /*S by default', async () => {
		const client = await traffic(['/?', '/*S', '/ch/1/mute'])
		await client.next()
		await client.next()

		expect(printed.map((line) => line.slice(13))).toEqual([
			`← module          /ch/1/mute`,
			`→ module          /ch/1/mute ,sfi "0" 0.0 0`,
		])
		await client.close()
	})

	test('a glob narrows it, log all lifts every filter', async () => {
		run('log /ch/1/f*')
		const client = await traffic(['/ch/1/mute', '/ch/1/fdr'])
		expect(printed.map(brief)).toEqual([`← 127.0.0.1:${client.port} /ch/1/fdr`, `→ 127.0.0.1:${client.port} /ch/1/fdr`])

		run('log all')
		const logged = emulator.waitFor({ address: '/*', direction: 'out' })
		client.send('/?')
		await logged
		expect(printed.map(brief)).toEqual([`← 127.0.0.1:${client.port} /?`, `→ 127.0.0.1:${client.port} /*`])
		await client.close()
	})

	test('pause stops the print while logging goes on; resume prints only new messages', async () => {
		expect(run('pause')).toEqual(['Live print paused'])
		const client = await traffic(['/ch/1/mute'])
		expect(printed).toEqual([])
		expect(emulator.log).toHaveLength(2)

		expect(run('resume')).toEqual(['Live print resumed'])
		await traffic(['/ch/1/fdr'])
		expect(printed.filter((line) => line.includes('/ch/1/mute'))).toEqual([])
		await client.close()
	})
})

describe('log show and clear', () => {
	test('log show reprints the last n entries that match the filter', async () => {
		const client = await traffic(['/?', '/ch/1/mute', '/ch/1/fdr'])
		await client.quiet(20)

		const lines = run('log show 2')

		expect(lines.map(brief)).toEqual([`← 127.0.0.1:${client.port} /ch/1/fdr`, `→ 127.0.0.1:${client.port} /ch/1/fdr`])
		await client.close()
	})

	test('clear empties the log', async () => {
		const client = await traffic(['/ch/1/mute'])

		expect(run('clear')).toEqual(['Log cleared'])
		expect(run('log show')).toEqual(['No messages'])
		await client.close()
	})
})

describe('meter', () => {
	test('sets a strip level or one word and says so', () => {
		expect(run('meter ch 1 -10')).toEqual(['ch 1 meters at -10'])
		expect(run('meter bus 2 -oo')).toEqual(['bus 2 meters at -oo'])
		expect(run('meter ch 1 gateLed 1')).toEqual(['ch 1 gateLed = 1'])
		expect(run('meter noise on')).toEqual(['Meter noise on'])
	})

	test('prints why a meter cannot be set', () => {
		expect(run('meter ch 41 -10')).toEqual(['ch meters go from 1 to 40'])
	})
})

describe('press, release, tap and turn', () => {
	test('print the value pushed, or why nothing was sent', () => {
		expect(run('press U1/1/bu')).toEqual(['U1/1/bu: nothing sent (mode OFF is not a MIDI mode)'])

		emulator.edit('/$ctl/user/U1/1/bu/mode', 'MIDICCP')
		expect(run('press U1/1/bu')).toEqual(['U1/1/bu val = 127'])
		expect(run('release /$ctl/user/U1/1/bu')).toEqual(['U1/1/bu val = 0'])
		expect(run('tap U1/1/bu')).toEqual(['U1/1/bu val = 127', 'U1/1/bu val = 0'])
	})

	test('turn says when the value was clamped', async () => {
		await emulator.stop()
		emulator = await startEmulator({ model: 'full' })
		session = createSession(emulator, (line) => printed.push(line))
		emulator.edit('/$ctl/user/3/2/enc/mode', 'MIDICC')
		emulator.edit('/$ctl/user/3/2/enc/val', '126')

		expect(run('turn 3/2/enc +3')).toEqual(['3/2/enc val = 127 (clamped into range)'])
		expect(run('turn 3/2/enc 1')).toEqual(['3/2/enc: nothing sent (at limit)'])
	})

	test('prints why a control cannot be pressed', () => {
		expect(run('press U9/1/bu')).toEqual(['Not a Custom Control: /$ctl/user/U9/1/bu'])
		expect(run('tap 1/1/bu')).toEqual(['wing-compact has no layer banks (1..16)'])
	})
})

describe('status, help and quit', () => {
	test('status shows the model, bind address and holder', () => {
		expect(run('status')).toEqual([
			'Model         compact',
			`Bind address  127.0.0.1:${emulator.port}`,
			'Subscription  none',
			`Native port   127.0.0.1:${emulator.nativePort}`,
			'Meters        none',
		])
	})

	test('help names every command', () => {
		const help = run('help').join('\n')

		for (const command of [
			'get',
			'set',
			'ls',
			'reset',
			'save',
			'log',
			'pause',
			'resume',
			'clear',
			'status',
			'meter',
			'press',
			'release',
			'tap',
			'turn',
			'quit',
		]) {
			expect(help).toContain(command)
		}
	})

	test('quit tells the caller to stop; other commands do not', () => {
		expect(session.run('quit')).toBe('quit')
		expect(session.run('status')).toBeUndefined()
	})

	test('a parse error is printed', () => {
		expect(run('get')).toEqual(['Usage: get <path>'])
	})
})
