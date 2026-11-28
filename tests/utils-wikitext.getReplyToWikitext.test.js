import { describe, expect, test } from 'vitest'

import { getReplyToWikitext } from '../src/shared/utils-wikitext'

describe('getReplyToWikitext', () => {
	test('uses the local template name and preserves usernames as positional parameters', () => {
		expect(getReplyToWikitext(['Zed', 'A=B', 'Alice'], 'Notif', 50)).toBe(
			'{{Notif|Zed|A{{=}}B|Alice}}',
		)
	})

	test('splits the list at the template limit without dropping or reordering names', () => {
		expect(getReplyToWikitext(['Zed', 'Bob', 'Alice'], 'Ping', 2)).toBe(
			'{{Ping|Zed|Bob}} {{Ping|Alice}}',
		)
	})
})
