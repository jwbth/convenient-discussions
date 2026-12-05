// @ts-check
import { test, expect } from '@playwright/test'

import {
	setupConvenientDiscussions,
	TEST_PAGES,
	getSectionButtonContainer,
} from './helpers/test-utils.js'

test.describe('Add subsection buttons', () => {
	test.beforeEach(async ({ page }) => {
		await setupConvenientDiscussions(page, {
			url: TEST_PAGES.JWBTH_TEST,
		})
	})

	test('hovering the section reply link reveals "Add subsection" buttons', async ({ page }) => {
		const sectionButtonContainer = getSectionButtonContainer(page, 'Last subsection')

		const replyLink = sectionButtonContainer.locator('.cd-replyButtonWrapper a')
		await expect(replyLink).toBeVisible({ timeout: 10_000 })

		await replyLink.hover()

		// The subsection button container should now be visible.
		const container = sectionButtonContainer.locator('+ .cd-addSubsectionButtons-container')
		await expect(container).toBeVisible({ timeout: 5000 })

		// Two <a> elements should be present with the expected labels.
		const buttons = container.locator('a')
		await expect(buttons).toHaveCount(2)

		await expect(container.getByText('Add subsection to "Last subsection"', { exact: true })).toBeVisible()
		await expect(container.getByText('Add subsection to "Section 1"', { exact: true })).toBeVisible()
		console.log('✅ Both "Add subsection" buttons are visible with expected labels')
	})
})
