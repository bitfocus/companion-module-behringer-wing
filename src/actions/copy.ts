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

	const strips = [
		...state.namedChoices.channels,
		...state.namedChoices.auxes,
		...state.namedChoices.busses,
		...state.namedChoices.matrices,
		...state.namedChoices.mains,
	]

	const actions: { [id in CopyActions]: CompanionActionWithCallback | undefined } = {
		[CopyActions.CopyStripSettings]: {
			name: 'Copy Strip Settings',
			description: 'Copy the EQ, dynamics, gate and/or filter of a strip to strips of the same type.',
			options: [
				{
					type: 'multidropdown',
					label: 'Sections',
					id: 'sections',
					choices: sectionChoices(['eq', 'dyn', 'gate', 'flt']),
					default: ['eq'],
				},
				{
					type: 'static-text',
					id: 'kind_note',
					label: '',
					value: 'Copying between different strip types, such as a channel to a bus, is not supported yet.',
				},
				GetDropdown('Copy From', 'src', strips),
				{ type: 'multidropdown', label: 'Copy To', id: 'dest', choices: strips, default: [] },
			],
			callback: async (event) => {
				const picked = event.options.sections
				const sections = (Array.isArray(picked) ? picked.map(String) : []).filter((id): id is StripSection =>
					Object.hasOwn(SECTION_LABELS, id),
				)
				const srcSel = getStringWithVariables(event, 'src')
				const src = parseStrip(srcSel)
				if (!src) {
					logger?.warn(`Copy Strip Settings skipped: ${srcSel} is not a strip`)
					return
				}
				const lacking = sections.filter((section) => sectionPath(src, section) === undefined)
				if (lacking.length > 0) {
					const names = lacking.map((section) => SECTION_LABELS[section]).join(', ')
					logger?.warn(`Copy Strip Settings: ${srcSel} has no ${names}, copying the rest`)
				}

				const dumps = await Promise.all(
					sections
						.filter((section) => !lacking.includes(section))
						.map(async (section) => ({ section, data: await stateHandler.getNodeData(sectionPath(src, section)!) })),
				)
				const missing = dumps.filter(({ data }) => data === undefined)
				if (missing.length > 0) {
					const nodes = missing.map(({ section }) => sectionPath(src, section)).join(', ')
					logger?.warn(`Copy Strip Settings skipped: no answer for ${nodes}`)
					return
				}

				const dests = event.options.dest
				for (const destSel of Array.isArray(dests) ? dests.map(String) : []) {
					const dest = parseStrip(destSel)
					if (!dest || (dest.index === src.index && dest.kind === src.kind)) continue
					if (dest.kind !== src.kind) {
						logger?.warn(`Copy Strip Settings skipped ${destSel}: copying from ${srcSel} needs the same strip type`)
						continue
					}
					for (const { section, data } of dumps) {
						// The protocol document only shows node Sets without a trailing comma, which a dump has
						const settings = data!.replace(/,+$/, '')
						const destNode = sectionPath(dest, section)!
						await send(destNode, settings)
						// A client's Set reaches the module only through `$` twins, which these leaves lack
						for (const leaf of settings.split(',').map((entry) => entry.slice(0, entry.indexOf('=')))) {
							const path = `${destNode}/${leaf}`
							if (stateHandler.state?.get(path) !== undefined) stateHandler.ensureLoaded(path)
						}
					}
				}
			},
		},
	}

	return actions
}
