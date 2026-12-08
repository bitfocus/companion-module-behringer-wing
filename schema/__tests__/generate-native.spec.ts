import { describe, expect, it } from 'vitest'
import { generateNativeSchema } from '../generate-native.ts'
import { encodeDefinition, parseNativeSchema } from '../native-definitions.ts'

// Rows as the capture's normalize.mjs writes them, from a WING Compact on FW 3.1.1.
const EQ =
	'{"id":1347251573,"idHex":"504d6d75","parentId":-359999897,"index":0,"name":"eq","path":"/ch/40/eq","type":"node","longname":"EQ","readOnly":false,"flags":"0000","raw":"ea8ad667504d6d7500000265710245510000"}'
const EQ_ON =
	'{"id":1032123178,"idHex":"3d84f32a","parentId":1347251573,"index":0,"name":"on","path":"/ch/40/eq/on","type":"int","longname":"EQ","min":0,"max":1,"readOnly":false,"flags":"0040","raw":"504d6d753d84f32a0000026f6e02455100400000000000000001"}'
const EQ_1F =
	'{"id":-566127616,"idHex":"de419400","parentId":1347251573,"index":6,"name":"1f","path":"/ch/40/eq/1f","type":"logf","longname":"FREQ 1","unit":"Hz","min":20,"max":20000.001953125,"steps":961,"readOnly":false,"flags":"0024","raw":"504d6d75de419400000602316606465245512031002441a00000469c4001000003c1"}'
const FLT_MDL =
	'{"id":885363063,"idHex":"34c59177","parentId":-183071960,"index":0,"name":"mdl","path":"/ch/40/flt/mdl","type":"enum","longname":"TOOL TYPE","items":[{"item":"TILT","longitem":"TILT EQ"},{"item":"MAX","longitem":"MAXER"},{"item":"AP1","longitem":"AP 90"},{"item":"AP2","longitem":"AP 180"}],"readOnly":false,"flags":"0050","raw":"f5168b2834c591770000036d646c09544f4f4c2054595045005000040454494c540754494c54204551034d4158054d41584552034150310541502039300341503206415020313830"}'
const ACTIDX =
	'{"id":-1123416412,"idHex":"bd0a06a4","parentId":-117261802,"index":0,"name":"$actidx","path":"/$ctl/lib/$actidx","type":"int","min":0,"max":21,"readOnly":true,"flags":"0240","raw":"f902ba16bd0a06a4000007246163746964780002400000000000000015"}'
// Made-up scene names; the generator must not pass the show's on.
const SCENES =
	'{"id":-338215449,"idHex":"ebd73de7","parentId":-117261802,"index":0,"name":"$scenes","path":"/$ctl/lib/$scenes","type":"enum","items":[{"item":"Opener","longitem":"SNAP"},{"item":"Encore","longitem":"SNAP"}],"readOnly":true,"flags":"0250","raw":"00"}'

const MODEL = JSON.stringify({
	blockPath: '/ch/40/eq',
	blockKind: 'ch.eq',
	model: 'STD',
	accepted: true,
	modelAfterSet: 'STD',
	stable: true,
	slots: [JSON.parse(EQ_ON), JSON.parse(EQ_1F)],
})

const generate = (definitions: string[], models: string[] = []): string =>
	generateNativeSchema(definitions.join('\n') + '\n', models.join('\n') + '\n')

describe('generateNativeSchema', () => {
	it('writes a header, the definitions as the console sent them and the slots per model', () => {
		const { header, definitions, models } = parseNativeSchema(generate([EQ, EQ_ON, EQ_1F, FLT_MDL], [MODEL]))

		expect(header).toEqual({
			format: 1,
			console: 'wing-compact',
			firmware: '3.1.1-0-g054c7f4b:release',
			captured: '2026-12-08',
		})
		expect(definitions.map((definition) => definition.path)).toEqual([
			'/ch/40/eq',
			'/ch/40/eq/on',
			'/ch/40/eq/1f',
			'/ch/40/flt/mdl',
		])
		expect(definitions[2]).toEqual({
			id: 0xde419400,
			parent: 0x504d6d75,
			index: 6,
			name: '1f',
			path: '/ch/40/eq/1f',
			type: 'logf',
			longname: 'FREQ 1',
			unit: 'Hz',
			min: 20,
			max: 20000.001953125,
			steps: 961,
			readOnly: false,
		})
		expect(models).toEqual([{ block: '/ch/40/eq', model: 'STD', slots: [definitions[1], definitions[2]] }])
	})

	it('re-encodes every record to the bytes the console sent', () => {
		const rows = [EQ, EQ_ON, EQ_1F, FLT_MDL]
		const { definitions } = parseNativeSchema(generate(rows))
		expect(definitions.map((definition) => encodeDefinition(definition).toString('hex'))).toEqual(
			rows.map((row) => (JSON.parse(row) as { raw: string }).raw),
		)
	})

	it('fails on a record whose fields do not give its raw bytes', () => {
		const broken = EQ_ON.replace('"max":1', '"max":2')
		expect(() => generate([broken])).toThrow('/ch/40/eq/on: fields do not encode to the raw record')
	})

	it('drops the scene names and the scene count of the show', () => {
		const text = generate([SCENES, ACTIDX])
		const { definitions } = parseNativeSchema(text)

		expect(text).not.toContain('Opener')
		expect(definitions[0]).toMatchObject({ path: '/$ctl/lib/$scenes', type: 'enum', items: [] })
		expect(definitions[1]).toMatchObject({ path: '/$ctl/lib/$actidx', min: 0, max: 0 })
	})
})
