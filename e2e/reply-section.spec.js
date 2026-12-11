// @ts-check
import { test, expect } from '@playwright/test'

import { getApiRequestParams, MEDIAWIKI_API } from './helpers/mediawiki-api.js'
import {
	getSectionButtonContainer,
	setupConvenientDiscussions,
	TEST_PAGES,
	waitForCommentFormBuilt,
} from './helpers/test-utils.js'

test.describe('Reply to section', () => {
	test.beforeEach(async ({ page }) => {
		await setupConvenientDiscussions(page, {
			url: TEST_PAGES.JWBTH_TEST,
			settings: { autopreview: true },
		})
	})

	test('automatically previews a section reply with Parsoid', async ({ page }) => {
		await getSectionButtonContainer(page, 'Section to add test comments')
			.locator('.cd-replyButtonWrapper a')
			.click()
		await waitForCommentFormBuilt(page)

		const form = page.locator('.cd-commentForm')
		const text = 'Preview test'
		const wikitext = `'''${text}'''`
		const [request] = await Promise.all([
			page.waitForRequest(async (request) => {
				if (!MEDIAWIKI_API.test(request.url())) return false
				const params = await getApiRequestParams(request)
				return (
					params.get('action') === 'parse' &&
					params.has('preview') &&
					params.get('text')?.includes(wikitext) === true
				)
			}),
			form.locator('.cd-commentForm-commentInput').getByRole('textbox').fill(wikitext),
		])
		const params = await getApiRequestParams(request)
		expect(params.get('parser')).toBe('parsoid')
		await expect(form.locator('.cd-commentForm-previewArea b', { hasText: text })).toBeVisible()
	})
})
