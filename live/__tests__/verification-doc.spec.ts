import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { CaseResult } from '../src/run.ts'
import { docOutcomes, updateVerificationDoc, type DocOutcome } from '../src/verification-doc.ts'

const fixture = readFileSync(new URL('./fixtures/console-verification.md', import.meta.url), 'utf8')
const compact = { model: 'compact' as const, firmware: '3.1.1' }

const rowOf = (markdown: string, action: string, variant: string): string[] | undefined =>
	markdown
		.split('\n')
		.map((line) => line.split('|').map((cell) => cell.trim()))
		.find((cells) => cells[1] === action && cells[2] === variant)
		?.slice(1, 6)

const pass = (category: DocOutcome['category'], action: string, variant: string): DocOutcome => ({
	category,
	action,
	variant,
	status: 'pass',
})

describe('updateVerificationDoc', () => {
	it('marks a matching row Verified with the console and its firmware', () => {
		const { markdown } = updateVerificationDoc(fixture, [pass('common', 'Set Level', 'Channel, no fade')], compact)
		expect(rowOf(markdown, 'Set Level', 'Channel, no fade')).toEqual([
			'Set Level',
			'Channel, no fade',
			'Verified',
			'Compact',
			'3.1.1',
		])
	})

	it('adds the model and raises the firmware only when newer', () => {
		const newer = updateVerificationDoc(fixture, [pass('fx', 'FX Tap Tempo', '')], { model: 'full', firmware: '3.2' })
		expect(rowOf(newer.markdown, 'FX Tap Tempo', '')).toEqual(['FX Tap Tempo', '', 'Verified', 'Compact, Full', '3.2'])
		const older = updateVerificationDoc(fixture, [pass('fx', 'FX Tap Tempo', '')], {
			model: 'compact',
			firmware: '3.0.5',
		})
		expect(rowOf(older.markdown, 'FX Tap Tempo', '')).toEqual(['FX Tap Tempo', '', 'Verified', 'Compact', '3.1.1'])
	})

	it('marks a failed row Known issue and keeps its consoles and firmware', () => {
		const outcome: DocOutcome = { ...pass('channel', 'Set Channel EQ Model', 'Mach EQ4'), status: 'fail' }
		const { markdown } = updateVerificationDoc(fixture, [outcome], { model: 'full', firmware: '3.2' })
		expect(rowOf(markdown, 'Set Channel EQ Model', 'Mach EQ4')).toEqual([
			'Set Channel EQ Model',
			'Mach EQ4',
			'Known issue',
			'Compact',
			'3.1.1',
		])
	})

	it('updates the one variant-less row of an action whatever the case variant', () => {
		const { markdown, changes } = updateVerificationDoc(fixture, [pass('common', 'Store Level', 'Channel')], compact)
		expect(rowOf(markdown, 'Store Level', '')?.[2]).toBe('Verified')
		expect(changes).toEqual([
			{ kind: 'updated', category: 'Common', action: 'Store Level', variant: '', status: 'Verified' },
		])
	})

	it('adds a precise row after the action rows when no variant matches', () => {
		const { markdown, changes } = updateVerificationDoc(
			fixture,
			[pass('common', 'Set Panorama', 'Channel, no fade')],
			compact,
		)
		const lines = markdown.split('\n')
		const added = lines.findIndex((l) => /^\| Set Panorama +\| Channel, no fade +\|/.test(l))
		expect(lines[added - 1]).toMatch(/^\| Set Panorama +\| Aux, bus, matrix, main/)
		expect(rowOf(markdown, 'Set Panorama', 'Channel, no fade, with fade')?.[2]).toBe('Not verified')
		expect(changes[0]).toMatchObject({ kind: 'added', action: 'Set Panorama', variant: 'Channel, no fade' })
	})

	it('reports the rows of a covered action that the run did not match', () => {
		const { unmatched } = updateVerificationDoc(fixture, [pass('common', 'Set Level', 'Channel, no fade')], compact)
		expect(unmatched.map((r) => r.variant)).toEqual([
			'Strip type not stated',
			'Channel, with fade',
			'Aux, bus, matrix, main',
			'DCA',
		])
	})

	it('changes nothing outside the tables it touched', () => {
		const { markdown } = updateVerificationDoc(
			fixture,
			[pass('common', 'Set Panorama', 'Channel, no fade, more text')],
			compact,
		)
		const before = fixture.split('\n')
		const after = markdown.split('\n')
		const commonStart = before.indexOf('### Common')
		const commonEnd = before.indexOf('### Configuration')
		expect(after.slice(0, commonStart)).toEqual(before.slice(0, commonStart))
		expect(after.slice(after.indexOf('### Configuration'))).toEqual(before.slice(commonEnd))
	})

	it('keeps a touched table aligned', () => {
		const { markdown } = updateVerificationDoc(
			fixture,
			[pass('common', 'Set Panorama', 'Channel, a much longer variant text here')],
			compact,
		)
		const lines = markdown.split('\n')
		const table = lines.slice(lines.indexOf('### Common') + 2, lines.indexOf('### Configuration') - 1)
		expect(new Set(table.map((l) => l.length)).size).toBe(1)
	})

	it('leaves the file as it was when nothing ran', () => {
		expect(updateVerificationDoc(fixture, [], compact).markdown).toBe(fixture)
	})
})

describe('docOutcomes', () => {
	const result = (overrides: Partial<CaseResult>): CaseResult => ({
		id: 'x',
		category: 'common',
		tier: 'safe',
		actions: [],
		status: 'pass',
		checks: [],
		logs: [],
		durationMs: 1,
		...overrides,
	})

	it('names the strip, the send and the fade the case ran with', () => {
		const outcomes = docOutcomes([
			result({ actions: [{ actionId: 'set-fader', name: 'Set Level', options: { sel: '/ch/40', fadeDuration: 0 } }] }),
			result({
				actions: [{ actionId: 'set-fader', name: 'Set Level', options: { sel: '/ch/40', fadeDuration: 300 } }],
			}),
			result({
				actions: [
					{
						actionId: 'set-send-fader',
						name: 'Set Send Level',
						options: { src: '/ch/40', dest: '/bus/16', fadeDuration: 0 },
					},
				],
			}),
			result({ actions: [{ actionId: 'set-mute', name: 'Set Mute', options: { sel: '/ch/40', mute: '1' } }] }),
		])
		expect(outcomes.map((o) => o.variant)).toEqual([
			'Channel, no fade',
			'Channel, with fade',
			'Channel to bus, no fade',
			'Channel, mute/unmute',
		])
	})

	it('leaves out unverified cases and lets a failure win over a pass of the same row', () => {
		const step = { actionId: 'set-fader', name: 'Set Level', options: { sel: '/ch/40', fadeDuration: 0 } }
		const outcomes = docOutcomes([
			result({ actions: [step] }),
			result({ actions: [step], status: 'fail' }),
			result({ actions: [{ ...step, name: 'Set Mute' }], status: 'unverified' }),
		])
		expect(outcomes).toEqual([{ category: 'common', action: 'Set Level', variant: 'Channel, no fade', status: 'fail' }])
	})
})
