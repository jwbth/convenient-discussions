// @ts-check
import { test, expect } from '@playwright/test'

import { setupConvenientDiscussions, TEST_PAGES } from './helpers/test-utils.js'

test.describe('Go to parent highlighting', () => {
	test.beforeEach(async ({ page }) => {
		// Using the test page provided by the user
		await setupConvenientDiscussions(page, {
			url: 'https://test.wikipedia.org/wiki/User_talk:JWBTH/CD_test_page',
			settings: { commentDisplay: 'compact' },
		})
	})

	test('should keep highlighting for full duration after second quick click of "Go to parent"', async ({
		page,
	}) => {
		// Find the first comment on the 1st level (so, above the 0th)
		const commentInfo = await page.evaluate(() => {
			const comment = window.convenientDiscussions.comments.find((c) => c.level === 1)
			if (!comment) return null

			return {
				index: comment.index,
				parentIndex: comment.getParent()?.index,
			}
		})

		if (!commentInfo) {
			throw new Error('Could not find a level 1 comment on the page')
		}

		if (commentInfo.parentIndex === undefined) {
			throw new Error('Level 1 comment has no parent')
		}

		console.log(
			`Testing comment index ${commentInfo.index}, parent index ${commentInfo.parentIndex}`,
		)

		// Hover over the comment to show the menu
		const commentPart = page.locator(
			`.cd-comment-part-first[data-cd-comment-index="${commentInfo.index}"]`,
		)
		await commentPart.hover()

		// Wait for the overlay to appear
		const overlay = page.locator(
			`.cd-comment-overlay[data-cd-comment-index="${commentInfo.index}"]`,
		)
		await expect(overlay).toBeVisible()

		const goToParentButton = overlay.locator('.cd-comment-button-goToParent')

		const parentUnderlay = page.locator(
			`.cd-comment-underlay[data-cd-comment-index="${commentInfo.parentIndex}"]`,
		)

		await page.clock.install()
		await goToParentButton.click()
		await expect(parentUnderlay).toHaveClass(/cd-comment-underlay-target/)

		// Wait 1000ms before clicking again. The first flash(1500ms) timer now has 500ms left.
		await page.clock.runFor(1000)

		// Click "Go to parent" a second time, resetting the highlight window to another 1500ms
		await goToParentButton.click()
		console.log('✅ Clicked "Go to parent" button (second time)')

		// 1000ms after the second click the highlight window has 500ms remaining.
		// Earlier there was a bug where the first flash's timer would resolve the second
		// flash's deferred, but it's now fixed.
		await page.clock.runFor(1000)
		await expect(parentUnderlay).toHaveClass(/cd-comment-underlay-target/)
		console.log('✅ Parent still highlighted 1000ms after second click')

		// Wait another 1000ms (now 2000ms after the second click). The 1500ms highlight
		// window will have expired, so the class should be gone.
		await page.clock.runFor(1000)
		await expect(parentUnderlay).not.toHaveClass(/cd-comment-underlay-target/)
		console.log('✅ Parent highlighting removed after duration expired')
	})
})

test('a spacious comment offers a way back after navigating to its parent', async ({ page }) => {
	await setupConvenientDiscussions(page, {
		url: `${TEST_PAGES.JWBTH_TEST}?uselang=en`,
		settings: { commentDisplay: 'spacious', collapseThreads: false },
	})

	const parent = page.locator('.cd-comment-part-first').filter({
		hasText: 'comment to test buttons',
		hasNotText: 'child comment of comment to test buttons',
	})
	const child = page.locator('.cd-comment-part-first', { hasText: 'child comment of comment to test buttons' })
	await child.getByTitle('Go to the parent comment', { exact: true }).click()
	await expect(parent.getByTitle('Go back to the child comment', { exact: true })).toBeVisible()
})
