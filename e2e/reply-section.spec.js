// @ts-check
import { test, expect } from '@playwright/test'

import { setupConvenientDiscussions, TEST_PAGES } from './helpers/test-utils.js'

test.describe('Reply to section', () => {
	test.beforeEach(async ({ page }) => {
		await setupConvenientDiscussions(page, {
			url: TEST_PAGES.JWBTH_TEST,
			settings: { autopreview: true },
		})
	})

	test('automatically previews a section reply with Parsoid', async ({ page }) => {
		// Each section ends with a .cd-replyButtonWrapper containing a reply link.
		const replyWrapper = page.locator('.cd-replyButtonWrapper').first()
		await expect(replyWrapper).toBeVisible({ timeout: 10_000 })

		await replyWrapper.locator('a').click()
		console.log('✅ Clicked section reply link')

		const form = page.locator('.cd-commentForm')
		await expect(form).toBeVisible({ timeout: 10_000 })
		const requestPromise = page.waitForRequest((request) => {
			const params = new URLSearchParams(request.postData() ?? '')
			return (
				params.get('action') === 'parse' &&
				params.has('preview') &&
				params.get('text')?.includes('Preview test') === true
			)
		})
		await form
			.locator('textarea.oo-ui-inputWidget-input')
			.first()
			.pressSequentially("'''Preview test'''")
		const request = await requestPromise
		const params = new URLSearchParams(request.postData() ?? '')
		expect(params.get('parser')).toBe('parsoid')
		await expect(
			form.locator('.cd-commentForm-previewArea b', { hasText: 'Preview test' }),
		).toBeVisible()
	})
})
