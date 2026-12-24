import { beforeEach, describe, expect, it } from 'vitest'
import { WingState } from '../state.js'
import * as StateUtil from '../utils.js'
import { getDeskModel } from '../../models/index.js'

describe('state utils', () => {
	let state: WingState

	beforeEach(() => {
		state = new WingState(getDeskModel())
	})

	describe('getNumberFromState', () => {
		it('reads float and int values', () => {
			state.set('/ch/1/fdr', [{ type: 'f', value: -3.5 }])
			state.set('/ch/1/mute', [{ type: 'i', value: 1 }])
			expect(StateUtil.getNumberFromState('/ch/1/fdr', state)).toBe(-3.5)
			expect(StateUtil.getNumberFromState('/ch/1/mute', state)).toBe(1)
		})

		it('parses numeric strings and rejects other strings', () => {
			state.set('/a', [{ type: 's', value: '12.5' }])
			state.set('/b', [{ type: 's', value: 'ON' }])
			expect(StateUtil.getNumberFromState('/a', state)).toBe(12.5)
			expect(StateUtil.getNumberFromState('/b', state)).toBeUndefined()
		})

		it('parses frequencies the console writes with k notation', () => {
			state.set('/main/1/eq/hf', [{ type: 's', value: '12k00' }])
			state.set('/main/1/eq/lf', [{ type: 's', value: '60.1' }])
			expect(StateUtil.getNumberFromState('/main/1/eq/hf', state)).toBe(12000)
			expect(StateUtil.getNumberFromState('/main/1/eq/lf', state)).toBe(60.1)
		})

		it('returns undefined for unknown paths', () => {
			expect(StateUtil.getNumberFromState('/nothing', state)).toBeUndefined()
		})

		it('stores -oo as the fader floor', () => {
			state.set('/ch/1/fdr', [{ type: 's', value: '-oo' }])
			expect(StateUtil.getNumberFromState('/ch/1/fdr', state)).toBe(-140)
		})
	})

	describe('getBooleanFromState', () => {
		it('maps 0 and 1 to booleans and anything else to undefined', () => {
			state.set('/on', [{ type: 'i', value: 1 }])
			state.set('/off', [{ type: 'i', value: 0 }])
			state.set('/other', [{ type: 'i', value: 2 }])
			expect(StateUtil.getBooleanFromState('/on', state)).toBe(true)
			expect(StateUtil.getBooleanFromState('/off', state)).toBe(false)
			expect(StateUtil.getBooleanFromState('/other', state)).toBeUndefined()
		})
	})

	describe('store and restore', () => {
		it('restores a stored value once', () => {
			state.set('/ch/1/fdr', [{ type: 'f', value: -10 }])
			StateUtil.storeValueForCommand('/ch/1/fdr', state)
			state.set('/ch/1/fdr', [{ type: 'f', value: 0 }])

			expect(StateUtil.restoreValueForCommand('/ch/1/fdr', state)).toBe(-10)
			expect(StateUtil.restoreValueForCommand('/ch/1/fdr', state)).toBeUndefined()
		})

		it('stores nothing when the path has no numeric value', () => {
			StateUtil.storeValueForCommand('/unknown', state)
			expect(StateUtil.restoreValueForCommand('/unknown', state)).toBeUndefined()
		})
	})

	describe('getOscValue', () => {
		it('reads a float change event as number and text', () => {
			state.set('/ch/1/fdr', [{ type: 'f', value: -3 }])
			expect(StateUtil.getOscValue('/ch/1/fdr', state)).toEqual({ number: -3, text: '-3' })
		})

		it('reads an integer change event as number and text', () => {
			state.set('/ch/1/mute', [{ type: 'i', value: 1 }])
			expect(StateUtil.getOscValue('/ch/1/mute', state)).toEqual({ number: 1, text: '1' })
		})

		it('reads a string change event as text only, without parsing it', () => {
			state.set('/ch/1/name', [{ type: 's', value: 'Kick' }])
			state.set('/ch/1/in/set/g', [{ type: 's', value: '12.5' }])
			expect(StateUtil.getOscValue('/ch/1/name', state)).toEqual({ text: 'Kick' })
			expect(StateUtil.getOscValue('/ch/1/in/set/g', state)).toEqual({ text: '12.5' })
		})

		it('takes the text and the value in its units from a ,sff get reply', () => {
			state.set('/ch/1/fdr', [
				{ type: 's', value: '-3.0' },
				{ type: 'f', value: 0.68 },
				{ type: 'f', value: -3 },
			])
			expect(StateUtil.getOscValue('/ch/1/fdr', state)).toEqual({ number: -3, text: '-3.0' })
		})

		it('takes the text and the integer value from a ,sfi get reply', () => {
			state.set('/ch/1/mute', [
				{ type: 's', value: 'ON' },
				{ type: 'f', value: 1 },
				{ type: 'i', value: 1 },
			])
			expect(StateUtil.getOscValue('/ch/1/mute', state)).toEqual({ number: 1, text: 'ON' })
		})

		it('takes the text of a ,sfi get reply whose int counts from 0, as a colour does', () => {
			state.set('/ch/1/col', [
				{ type: 's', value: '9' },
				{ type: 'f', value: 0.73 },
				{ type: 'i', value: 8 },
			])
			expect(StateUtil.getOscValue('/ch/1/col', state)).toEqual({ number: 9, text: '9' })
		})

		it('keeps the get reply offset for a later change event', () => {
			state.set('/ch/1/col', [
				{ type: 's', value: '9' },
				{ type: 'f', value: 0.73 },
				{ type: 'i', value: 8 },
			])
			state.set('/ch/1/col', [{ type: 'i', value: 3 }])
			expect(StateUtil.getOscValue('/ch/1/col', state)).toEqual({ number: 4, text: '4' })
			expect(state.get('/ch/1/col')?.at(-1)).toEqual({ type: 'i', value: 3 })
		})

		it('keeps no text for a change event after a get reply whose int is its text', () => {
			state.set('/ch/1/mute', [
				{ type: 's', value: '1' },
				{ type: 'f', value: 1 },
				{ type: 'i', value: 1 },
			])
			state.set('/ch/1/mute', [{ type: 'i', value: 0 }])
			expect(state.get('/ch/1/mute')).toEqual([{ type: 'i', value: 0 }])
		})

		it('returns nothing for a path with no stored value', () => {
			expect(StateUtil.getOscValue('/nothing', state)).toEqual({})
		})
	})
})
