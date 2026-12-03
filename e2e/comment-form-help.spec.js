// @ts-check
import { test, expect } from '@playwright/test'

import { setupConvenientDiscussions, TEST_PAGES } from './helpers/test-utils.js'

/**
 * Open reply forms and wait until the last opened one has focused its comment input, which it does after
 * loading its toolbar: the focus change would close a popover opened earlier.
 *
 * @param {import('@playwright/test').Page} page
 * @param {number[]} commentIndexes
 */
async function openReplyForms(page, commentIndexes) {
	await page.evaluate((indexes) => {
		indexes.forEach((index) => window.convenientDiscussions.comments[index].reply())
	}, commentIndexes)
	await expect(page.locator('.cd-commentForm .wikiEditor-ui-toolbar')).toHaveCount(
		commentIndexes.length,
		{ timeout: 15_000 },
	)
	await expect
		.poll(
			() =>
				page.evaluate(
					() =>
						window.convenientDiscussions.commentForms.at(-1)?.commentInput.$input[0] ===
						document.activeElement,
				),
			{ timeout: 15_000 },
		)
		.toBe(true)
}

test.describe('Comment form help popover', () => {
	test.beforeEach(async ({ page }) => {
		await setupConvenientDiscussions(page, { url: TEST_PAGES.JWBTH_TEST })
	})

	test('opens from the keyboard and closes on Esc without cancelling the form', async ({ page }) => {
		await openReplyForms(page, [0])
		const form = page.locator('.cd-commentForm')
		const helpButton = form.getByRole('button', { name: '?', exact: true })
		const popover = page.locator('.cdx-popover.cd-helpPopup')
		const firstLink = popover.getByRole('link').first()

		await helpButton.focus()
		await page.keyboard.press('Enter')
		await expect(popover).toBeVisible({ timeout: 10_000 })
		await expect(helpButton).toHaveAttribute('aria-expanded', 'true')
		await expect(firstLink).toHaveAttribute('target', '_blank')

		// The links follow the button in the tab order.
		await page.keyboard.press('Tab')
		await expect(firstLink).toBeFocused()

		await page.keyboard.press('Escape')
		await expect(popover).toBeHidden()
		await expect(helpButton).toBeFocused()
		await expect(helpButton).toHaveAttribute('aria-expanded', 'false')
		await expect(form).toBeVisible()
	})

	test('shows one form\'s popover at a time and toggles it with its button', async ({ page }) => {
		await openReplyForms(page, [0, 2])
		const forms = page.locator('.cd-commentForm')
		const helpButtons = forms.getByRole('button', { name: '?', exact: true })
		const popover = page.locator('.cdx-popover.cd-helpPopup')
		await expect(helpButtons).toHaveCount(2)

		await helpButtons.nth(0).click()
		await expect(popover).toBeVisible({ timeout: 10_000 })
		await helpButtons.nth(1).click()
		await expect(popover).toHaveCount(1)
		await expect(helpButtons.nth(0)).toHaveAttribute('aria-expanded', 'false')
		await expect(helpButtons.nth(1)).toHaveAttribute('aria-expanded', 'true')

		await helpButtons.nth(1).click()
		await expect(popover).toHaveCount(0)
		await expect(helpButtons.nth(1)).toHaveAttribute('aria-expanded', 'false')

		await helpButtons.nth(1).click()
		await expect(popover).toBeVisible()
		await forms.nth(1).getByRole('button', { name: 'Cancel', exact: true }).click()
		await expect(forms).toHaveCount(1)
		await expect(popover).toHaveCount(0)
	})
})
