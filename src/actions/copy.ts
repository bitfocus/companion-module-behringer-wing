import type { CompanionActionDefinitions, DropdownChoice } from '@companion-module/base'
import type { CompanionActionWithCallback } from './common.js'
import type { InstanceBaseExt } from '../types.js'
import type { WingConfig } from '../config.js'
import { GetDropdown } from '../choices/common.js'
import { getStringWithVariables } from './utils.js'
import { parseStrip, sectionPath, type StripSection } from '../paths/index.js'

export enum CopyActions {
	CopyStripSettings = 'copy-strip-settings',
}

const SECTION_LABELS: Record<StripSection, string> = { eq: 'EQ', dyn: 'Dynamics', gate: 'Gate', flt: 'Filter' }
const sectionChoices = (sections: StripSection[]): DropdownChoice[] =>
	sections.map((id) => ({ id, label: SECTION_LABELS[id] }))

export function createCopyActions(self: InstanceBaseExt<WingConfig>): CompanionActionDefinitions {
	const send = self.connection!.sendCommand.bind(self.connection)
	const stateHandler = self.stateHandler!
	const state = stateHandler.state!
	const logger = self.logger

	const kinds = [
		{ id: 'ch', label: 'Channel', strips: state.namedChoices.channels },
		{ id: 'aux', label: 'Aux', strips: state.namedChoices.auxes },
		{ id: 'bus', label: 'Bus', strips: state.namedChoices.busses },
		{ id: 'mtx', label: 'Matrix', strips: state.namedChoices.matrices },
		{ id: 'main', label: 'Main', strips: state.namedChoices.mains },
	]
	const shownFor = (kind: string) => `$(options:kind) == '${kind}'`

	const actions: { [id in CopyActions]: CompanionActionWithCallback | undefined } = {
		[CopyActions.CopyStripSettings]: {
			name: 'Copy Strip Settings',
			description: 'Copy the EQ, dynamics, gate or filter of a strip to strips of the same type.',
			options: [
				{
					...GetDropdown(
						'Strip Type',
						'kind',
						kinds.map(({ id, label }) => ({ id, label })),
					),
					disableAutoExpression: true,
				},
				{
					...GetDropdown('Section', 'chSection', sectionChoices(['eq', 'dyn', 'gate', 'flt'])),
					isVisibleExpression: shownFor('ch'),
				},
				{
					...GetDropdown('Section', 'section', sectionChoices(['eq', 'dyn'])),
					isVisibleExpression: `$(options:kind) != 'ch'`,
				},
				...kinds.flatMap(({ id, label, strips }): CompanionActionWithCallback['options'] => [
					{
						...GetDropdown(`Copy From ${label}`, `src-${id}`, strips),
						isVisibleExpression: shownFor(id),
					},
					{
						type: 'multidropdown',
						label: `Copy To ${label}s`,
						id: `dest-${id}`,
						choices: strips,
						default: [],
						isVisibleExpression: shownFor(id),
					},
				]),
			],
			callback: async (event) => {
				const kind = getStringWithVariables(event, 'kind')
				const section = getStringWithVariables(event, kind === 'ch' ? 'chSection' : 'section') as StripSection
				const srcSel = getStringWithVariables(event, `src-${kind}`)
				const src = parseStrip(srcSel)
				const srcNode = src && Object.hasOwn(SECTION_LABELS, section) ? sectionPath(src, section) : undefined
				if (!src || !srcNode) {
					logger?.warn(`Copy Strip Settings skipped: ${srcSel} has no section ${section}`)
					return
				}

				const data = await stateHandler.getNodeData(srcNode)
				if (data === undefined) {
					logger?.warn(`Copy Strip Settings skipped: no answer for ${srcNode}`)
					return
				}
				// The protocol document only shows node Sets without a trailing comma, which a dump has
				const settings = data.replace(/,+$/, '')
				const leaves = settings.split(',').map((entry) => entry.slice(0, entry.indexOf('=')))

				const picked = event.options[`dest-${kind}`]
				for (const destSel of Array.isArray(picked) ? picked.map(String) : []) {
					const dest = parseStrip(destSel)
					if (!dest || dest.kind !== src.kind || dest.index === src.index) continue
					const destNode = sectionPath(dest, section)!
					await send(destNode, settings)
					// A client's Set reaches the module only through `$` twins, which these leaves lack
					for (const leaf of leaves) {
						const path = `${destNode}/${leaf}`
						if (stateHandler.state?.get(path) !== undefined) stateHandler.ensureLoaded(path)
					}
				}
			},
		},
	}

	return actions
}
