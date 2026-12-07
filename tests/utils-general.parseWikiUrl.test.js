import { beforeEach, expect, test } from 'vitest'

import cd from '../src/loader/cd'
import { parseWikiUrl } from '../src/shared/utils-general'

beforeEach(() => {
	cd.g.serverName = 'en.wikipedia.org'
	cd.g.articlePathRegexp = /^\/wiki\/(.*)/
	cd.g.startsWithScriptTitleRegexp = /^\/w\/index\.php\?title=/
})

test.each([
	'/wiki/User:Apuuli_masindi?redlink=1',
	'/w/index.php?title=User:Apuuli_masindi&action=edit&redlink=1',
	'https://en.wikipedia.org/w/index.php?title=User%3AApuuli_masindi&redlink=1',
])('drops the query from %s', (url) => {
	expect(parseWikiUrl(url)).toEqual({
		pageName: 'User:Apuuli masindi',
		hostname: 'en.wikipedia.org',
		fragment: undefined,
	})
})

test('keeps the fragment after a query', () => {
	expect(parseWikiUrl('/wiki/Talk:Foo?action=view#Bar_baz')?.fragment).toBe('Bar_baz')
})
