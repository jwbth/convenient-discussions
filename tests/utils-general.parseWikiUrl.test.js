// @vitest-environment-options {"url": "https://commons.wikimedia.org/wiki/Talk:Foo/Archive"}

import { beforeEach, expect, test } from 'vitest'

import cd from '../src/loader/cd'
import Parser from '../src/shared/Parser'
import { createUrlGlobals, parseWikiUrl } from '../src/shared/utils-general'

import { initCommonsGlobals } from './utils-wikiGlobals'

beforeEach(() => {
	initCommonsGlobals()
	cd.g.serverName = location.hostname
})

test.each([
	'https://commons.wikimedia.org/wiki/User:Apuuli_masindi?redlink=1',
	'/wiki/User:Apuuli_masindi?action=edit&redlink=1',
	'/w/index.php?title=User%3AApuuli_masindi&action=edit&redlink=1',
	'/w/index.php?redlink=1&title=User%3AApuuli+masindi',
	'./User:Apuuli_masindi?redlink=1',
])('reads the page name from %s', (url) => {
	expect(parseWikiUrl(url)?.pageName).toBe('User:Apuuli masindi')
})

test('reads the title from a query-based article path outside the wiki script', () => {
	Object.assign(cd.g, createUrlGlobals({ wgArticlePath: '/wiki?title=$1', wgScript: '/w/index.php' }))

	expect(parseWikiUrl('/wiki?redlink=1&title=User%3AApuuli+masindi')?.pageName).toBe(
		'User:Apuuli masindi',
	)
})

test('keeps the host name, the fragment, and the query string', () => {
	expect(parseWikiUrl('//en.wikipedia.org/wiki/Talk:Foo?action=view#Bar_baz')).toEqual({
		pageName: 'Talk:Foo',
		hostname: 'en.wikipedia.org',
		fragment: 'Bar_baz',
		search: '?action=view',
	})
})

test.each(['', '#Section', 'https://example.org/2026/11/news', 'mailto:someone@example.org'])(
	'finds no page in %j',
	(url) => {
		expect(parseWikiUrl(url)).toBeUndefined()
	},
)

test('identifies the user linked from a red link without action=edit', () => {
	const link = document.createElement('a')
	link.setAttribute('href', '/wiki/User:Apuuli_masindi?redlink=1')

	expect(Parser.processLink(link)).toEqual({ userName: 'Apuuli masindi', linkType: 'user' })
})
