// @ts-check
import { expect, test } from '@playwright/test'

import { setupConvenientDiscussions, TEST_PAGES } from './helpers/test-utils.js'

test.beforeEach(async ({ page }) => {
	await setupConvenientDiscussions(page, {
		url: `${TEST_PAGES.JWBTH_TEST}?uselang=en`,
		settings: { 'upload-onboarded': false, 'manyForms-onboarded': true },
	})
})

/**
 * Open a reply form and wait until it has focused its comment input, which it does after loading its
 * toolbar.
 *
 * @param {import('@playwright/test').Page} page
 * @param {number} commentIndex
 */
async function openReplyForm(page, commentIndex) {
	await page.evaluate((index) => {
		window.convenientDiscussions.comments[index].reply()
	}, commentIndex)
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

/**
 * @param {import('@playwright/test').Page} page
 * @returns {Promise<unknown>}
 */
function getUploadOnboarded(page) {
	return page.evaluate(() => window.convenientDiscussions.settings.get('upload-onboarded'))
}

test('the dismiss button closes the onboarding popup for good', async ({ page }) => {
	await openReplyForm(page, 0)
	const popup = page.locator('.cdx-popover.cd-popup-onboarding')
	await expect(popup).toBeVisible({ timeout: 10_000 })

	await popup.getByRole('button', { name: 'Okay, got it' }).click()
	await expect(popup).toHaveCount(0)
	await expect.poll(() => getUploadOnboarded(page)).toBe(true)
})

test('the onboarding popup closes on a click elsewhere without counting as seen', async ({
	page,
}) => {
	await openReplyForm(page, 0)
	const popup = page.locator('.cdx-popover.cd-popup-onboarding')
	await expect(popup).toBeVisible({ timeout: 10_000 })

	// Typing in the comment input, which the popup points to, keeps it open.
	await page.keyboard.type('a')
	await page.locator('.cd-commentForm textarea').first().click()
	await expect(popup).toBeVisible()

	await page.locator('#firstHeading').click()
	await expect(popup).toHaveCount(0)
	expect(await getUploadOnboarded(page)).toBe(false)

	// Not shown again until the page is reloaded
	await openReplyForm(page, 2)
	await page.waitForTimeout(1000)
	await expect(popup).toHaveCount(0)
})

test('Esc in the comment input closes the onboarding popup, not the form', async ({ page }) => {
	await openReplyForm(page, 0)
	const popup = page.locator('.cdx-popover.cd-popup-onboarding')
	await expect(popup).toBeVisible({ timeout: 10_000 })

	await page.keyboard.press('Escape')
	await expect(popup).toHaveCount(0)
	await expect(page.locator('.cd-commentForm')).toHaveCount(1)
	expect(await getUploadOnboarded(page)).toBe(false)
})
