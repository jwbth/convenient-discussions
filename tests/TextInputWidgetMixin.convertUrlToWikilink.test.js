import { beforeAll, expect, test } from 'vitest'

import TextInputWidgetMixin from '../src/TextInputWidgetMixin'
import cd from '../src/loader/cd'

import { initCommonsGlobals } from './utils-wikiGlobals'

beforeAll(() => {
	initCommonsGlobals()
	cd.g.serverName = 'commons.wikimedia.org'
	mw.config.set('wgScript', '/w/index.php')
})

const input = Object.assign(Object.create(TextInputWidgetMixin.prototype), {
	supportsComplexMarkup: true,
	pushPending() {
		return this
	},
	popPending() {
		return this
	},
	setDisabled() {
		return this
	},
	focus() {},
})

test.each([
	'/wiki/User:Example?redlink=1',
	'/w/index.php?redlink=1&title=User%3AExample',
])('pasting a red link to %s produces a wikilink', async (path) => {
	const url = new URL(path, 'https://commons.wikimedia.org').href

	expect(await input.convertUrlToWikilink(url)).toBe('[[User:Example]]')
})

test('pasting a history link preserves its action', async () => {
	const url =
		'https://commons.wikimedia.org/w/index.php?title=User:Example&redlink=1&action=edit&action=history'

	expect(await input.convertUrlToWikilink(url, 'History')).toBe(`[${url} History]`)
})
