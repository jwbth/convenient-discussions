// @vitest-environment-options {"url": "https://commons.wikimedia.org/wiki/Test"}

import { beforeEach, expect, test } from 'vitest'

import cd from '../src/loader/cd'
import { getUserLink, parseLiveWikiUrl } from '../src/utils-window'

import { initCommonsGlobals } from './utils-wikiGlobals'

beforeEach(() => {
	initCommonsGlobals()
	cd.g.serverName = location.hostname
	mw.config.set('wgScript', '/w/index.php')
})

test.each([
	'https://commons.wikimedia.org/wiki/User:Apuuli_masindi?redlink=1',
	'/w/index.php?redlink=1&title=User%3AApuuli+masindi',
	'./User:Apuuli_masindi?redlink=1',
])('identifies the user linked from %s', (href) => {
	const link = document.createElement('a')
	link.href = href

	expect(getUserLink(link)).toEqual({ userName: 'Apuuli masindi', linkType: 'user' })
})

test('reads title from a query-based article path outside the wiki script', () => {
	cd.g.articlePathRegexp = /^\/wiki\?title=(.*)/
	const link = document.createElement('a')
	link.href = '/wiki?redlink=1&title=User%3AApuuli+masindi'

	expect(getUserLink(link)?.userName).toBe('Apuuli masindi')
})

test('does not treat an empty href as a link to the current page', () => {
	expect(parseLiveWikiUrl('')).toBeUndefined()
})
