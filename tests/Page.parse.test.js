import { expect, test, vi } from 'vitest'

import Page from '../src/Page'
import cd from '../src/loader/cd'
import pageRegistry from '../src/pageRegistry'

test('parses the page without updating the watchlist when logged out', async () => {
	const parse = { revid: 123 }
	const post = vi.fn().mockResolvedValue({ parse })
	const postWithEditToken = vi.fn().mockResolvedValue({})
	Object.assign(cd, {
		getApi: () => ({ post, postWithEditToken }),
		user: { isRegistered: () => false },
	})
	const page = new Page(new mw.Title('Example', 1), pageRegistry)

	await expect(page.parse(undefined, false, true)).resolves.toBe(parse)
	expect(post).toHaveBeenCalledWith(expect.objectContaining({ action: 'parse' }))
	expect(postWithEditToken).not.toHaveBeenCalled()
})
