import { describe, expect, it } from 'vitest'
import type { CompanionActionDefinitions } from '@companion-module/base'
import { createActions } from '../index.js'
import { CommonActions } from '../common.js'
import { actionEvent, callbackContext, createFakeInstance } from '../../__tests__/mock/instance.js'
import { StateUtil, WingState } from '../../state/index.js'
import type { DeskContext } from '../../desk-context.js'

describe('actions after the state is cleared', () => {
	function setup() {
		const fake = createFakeInstance()
		let state = fake.state
		const desk: DeskContext = {
			...fake.desk,
			get state() {
				return state
			},
		}
		const actions = createActions(desk, fake.actionHooks) as unknown as CompanionActionDefinitions
		const clearState = (): WingState => {
			state = new WingState(fake.model)
			return state
		}
		const action = (id: string) => {
			const def = actions[id]
			if (!def) throw new Error(`No action '${id}'`)
			return def
		}
		return { fake, clearState, action }
	}

	it('learn the level from the current state', async () => {
		const { fake, clearState, action } = setup()
		fake.setDesk('/ch/1/fdr', -30)
		clearState().set('/ch/1/fdr', [{ type: 'f', value: -12 }])
		const learn = action(CommonActions.SetFader).learn
		expect(await learn?.(actionEvent(CommonActions.SetFader, { sel: '/ch/1' }), callbackContext)).toEqual({
			level: -12,
		})
	})

	it('toggle the insert from the current state', async () => {
		const { fake, clearState, action } = setup()
		fake.setDesk('/ch/1/preins/on', 1)
		clearState().set('/ch/1/preins/on', [{ type: 'f', value: 0 }])
		await action(CommonActions.SetInsertOn).callback(
			actionEvent(CommonActions.SetInsertOn, { sel: '/ch/1', insert: 'pre', enable: '2' }),
			callbackContext,
		)
		expect(fake.sent).toEqual([{ path: '/ch/1/preins/on', value: 1 }])
	})

	it('store the level in the current state', async () => {
		const { fake, clearState, action } = setup()
		fake.setDesk('/ch/1/fdr', -30)
		const state = clearState()
		state.set('/ch/1/fdr', [{ type: 'f', value: -5 }])
		await action(CommonActions.StoreFader).callback(
			actionEvent(CommonActions.StoreFader, { sel: '/ch/1' }),
			callbackContext,
		)
		expect(StateUtil.getValueFromKey('/ch/1/fdr', state)).toBe(-5)
	})
})
