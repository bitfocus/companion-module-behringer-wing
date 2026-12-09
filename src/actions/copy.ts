import { createModuleLogger } from '@companion-module/base'
import type {
	CompanionActionDefinitions,
	CompanionInputFieldMultiDropdown,
	DropdownChoice,
} from '@companion-module/base'
import type { ActionSchema } from '../types.js'
import type { DeskContext, NodeData } from '../desk-context.js'
import { GetDropdown } from '../choices/common.js'
import { getStringFromStripIndex, getStringWithVariables, getStripIndexFromSelidx } from './utils.js'
import { Desk } from '../commands/control.js'
import { parseStrip, sectionPath, type Strip, type StripSection } from '../paths/index.js'

const logger = createModuleLogger('Actions')

export enum CopyActions {
	CopyStripSettings = 'copy-strip-settings',
	CopySelectedStripSettings = 'copy-selected-strip-settings',
	PasteStripSettingsToSelected = 'paste-strip-settings-to-selected',
}

const SECTION_LABELS: Record<StripSection, string> = { eq: 'EQ', dyn: 'Dynamics', gate: 'Gate', flt: 'Filter' }
const sectionChoices = (sections: StripSection[]): DropdownChoice[] =>
	sections.map((id) => ({ id, label: SECTION_LABELS[id] }))

const sectionsOption: CompanionInputFieldMultiDropdown<'sections'> = {
	type: 'multidropdown',
	label: 'Sections',
	id: 'sections',
	choices: sectionChoices(['eq', 'dyn', 'gate', 'flt']),
	default: ['eq'],
}

export type CopyActionSchemas = {
	[CopyActions.CopyStripSettings]: ActionSchema<{ sections: string[]; src: string; dest: string[] }>
	[CopyActions.CopySelectedStripSettings]: ActionSchema<{ sections: string[] }>
	[CopyActions.PasteStripSettingsToSelected]: ActionSchema<Record<never, never>>
}

interface SectionDump {
	section: StripSection
	data: NodeData
}

const knownSections = (ids: string[] | undefined): StripSection[] =>
	(ids ?? []).filter((id): id is StripSection => Object.hasOwn(SECTION_LABELS, id))

async function readSections(
	desk: DeskContext,
	actionName: string,
	srcSel: string,
	src: Strip,
	sections: StripSection[],
): Promise<SectionDump[] | undefined> {
	const lacking = sections.filter((section) => sectionPath(src, section) === undefined)
	if (lacking.length > 0) {
		const names = lacking.map((section) => SECTION_LABELS[section]).join(', ')
		logger.warn(`${actionName}: ${srcSel} has no ${names}, copying the rest`)
	}

	const dumps = await Promise.all(
		sections
			.filter((section) => !lacking.includes(section))
			.map(async (section) => ({ section, data: await desk.osc.readNode(sectionPath(src, section)!) })),
	)
	const missing = dumps.filter(({ data }) => data === undefined)
	if (missing.length > 0) {
		const nodes = missing.map(({ section }) => sectionPath(src, section)).join(', ')
		logger.warn(`${actionName} skipped: no answer for ${nodes}`)
		return undefined
	}
	return dumps as SectionDump[]
}

function writeSections(desk: DeskContext, dest: Strip, dumps: SectionDump[]): void {
	for (const { section, data } of dumps) {
		const destNode = sectionPath(dest, section)!
		if (typeof data !== 'string') {
			desk.osc.pasteNode(destNode, data)
			continue
		}
		// The protocol document only shows node Sets without a trailing comma, which a dump has
		const settings = data.replace(/,+$/, '')
		desk.osc.set(destNode, settings)
		// A client's Set reaches the module only through `$` twins, which these leaves lack
		for (const leaf of settings.split(',').map((entry) => entry.slice(0, entry.indexOf('=')))) {
			const path = `${destNode}/${leaf}`
			if (desk.state.get(path) !== undefined) void desk.osc.read(path)
		}
	}
}

async function readSelectedStrip(
	desk: DeskContext,
	actionName: string,
): Promise<{ sel: string; strip: Strip } | undefined> {
	const answered = await desk.osc.read(Desk.selectedIndex)
	const selected = desk.state.get(Desk.selectedIndex)?.[0]
	if (!answered || selected === undefined) {
		logger.warn(`${actionName} skipped: the console did not answer the selected strip`)
		return undefined
	}
	const sel = getStringFromStripIndex(desk.model, getStripIndexFromSelidx(selected))
	const strip = parseStrip(sel)
	if (!strip) {
		logger.warn(`${actionName} skipped: the selected strip ${String(selected.value)} is unknown`)
		return undefined
	}
	return { sel, strip }
}

export function createCopyActions(desk: DeskContext): CompanionActionDefinitions<CopyActionSchemas> {
	const namedChoices = desk.state.namedChoices

	const strips = [
		...namedChoices.channels,
		...namedChoices.auxes,
		...namedChoices.busses,
		...namedChoices.matrices,
		...namedChoices.mains,
	]

	let clipboard: { srcSel: string; src: Strip; dumps: SectionDump[] } | undefined

	const actions: CompanionActionDefinitions<CopyActionSchemas> = {
		[CopyActions.CopyStripSettings]: {
			name: 'Copy Strip Settings',
			description: 'Copy processing sections of a strip to strips of the same type.',
			options: [
				sectionsOption,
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
				const sections = knownSections(event.options.sections)
				const srcSel = getStringWithVariables(event, 'src')
				const src = parseStrip(srcSel)
				if (!src) {
					logger.warn(`Copy Strip Settings skipped: ${srcSel} is not a strip`)
					return
				}
				const dumps = await readSections(desk, 'Copy Strip Settings', srcSel, src, sections)
				if (!dumps) return

				for (const destSel of event.options.dest ?? []) {
					const dest = parseStrip(destSel)
					if (!dest || (dest.index === src.index && dest.kind === src.kind)) continue
					if (dest.kind !== src.kind) {
						logger.warn(`Copy Strip Settings skipped ${destSel}: copying from ${srcSel} needs the same strip type`)
						continue
					}
					writeSections(desk, dest, dumps)
				}
			},
		},
		[CopyActions.CopySelectedStripSettings]: {
			name: 'Copy Selected Strip Settings',
			description: 'Copy processing sections of the strip selected on the console.',
			options: [sectionsOption],
			callback: async (event) => {
				clipboard = undefined
				const selected = await readSelectedStrip(desk, 'Copy Selected Strip Settings')
				if (!selected) return
				const { sel: srcSel, strip: src } = selected
				const dumps = await readSections(
					desk,
					'Copy Selected Strip Settings',
					srcSel,
					src,
					knownSections(event.options.sections),
				)
				if (dumps?.length) clipboard = { srcSel, src, dumps }
			},
		},
		[CopyActions.PasteStripSettingsToSelected]: {
			name: 'Paste Strip Settings to Selected',
			description: 'Paste the copied processing sections to the strip selected on the console.',
			options: [],
			callback: async () => {
				if (!clipboard) {
					logger.warn('Paste Strip Settings to Selected skipped: nothing copied')
					return
				}
				const { srcSel, src, dumps } = clipboard
				const selected = await readSelectedStrip(desk, 'Paste Strip Settings to Selected')
				if (!selected) return
				const { sel: destSel, strip: dest } = selected
				if (dest.kind !== src.kind) {
					logger.warn(
						`Paste Strip Settings to Selected skipped ${destSel}: pasting from ${srcSel} needs the same strip type`,
					)
					return
				}
				writeSections(desk, dest, dumps)
			},
		},
	}

	return actions
}
