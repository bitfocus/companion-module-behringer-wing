import { expect, test } from 'vitest'
import { testTree } from '../../__tests__/test-tree.ts'
import { complete } from '../complete.ts'

const children = (path: string): string[] | undefined => (path === '/' ? ['ch'] : testTree.children(path))

test.each<[string, [string[], string]]>([
	[
		'',
		[
			[
				'get ',
				'set ',
				'ls ',
				'reset ',
				'save ',
				'log ',
				'meter ',
				'press ',
				'release ',
				'tap ',
				'turn ',
				'pause ',
				'resume ',
				'clear ',
				'status ',
				'help ',
				'quit ',
			],
			'',
		],
	],
	['re', [['reset ', 'release ', 'resume '], 're']],
	['get ', [['/ch/'], '']],
	['get /', [['/ch/'], '/']],
	['ls /c', [['/ch/'], '/c']],
	['get /ch/1/', [['/ch/1/fdr', '/ch/1/$fdr', '/ch/1/pan', '/ch/1/mute', '/ch/1/name', '/ch/1/eq/'], '/ch/1/']],
	['set /ch/1/m', [['/ch/1/mute'], '/ch/1/m']],
	['get /ch/1/e', [['/ch/1/eq/'], '/ch/1/e']],
	['get /nope/x', [[], '/nope/x']],
	['set /ch/1/mute 1', [[], '1']],
	['save /ch', [[], '/ch']],
	['press /c', [['/ch/'], '/c']],
	['turn /ch/1/e', [['/ch/1/eq/'], '/ch/1/e']],
])('%j', (line, expected) => {
	expect(complete(line, children)).toEqual(expected)
})
