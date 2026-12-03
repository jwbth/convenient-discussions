// @ts-check
import { expect, test } from '@playwright/test'

import { interceptUserOptionWrites } from './helpers/mediawiki-api.js'
import { setupConvenientDiscussions } from './helpers/test-utils.js'

test('the section authors popover toggles from the keyboard and goes away on page reboot', async ({
	page,
}) => {
	await interceptUserOptionWrites(page)
	await setupConvenientDiscussions(page)

	const button = page.locator('.cd-section-metadata-authorcount-link a').first()
	const popover = page.locator('.cdx-popover.cd-popup-authors')

	await button.focus()
	await page.keyboard.press('Enter')
	await expect(popover).toBeVisible({ timeout: 10_000 })
	await expect(button).toHaveAttribute('aria-expanded', 'true')

	await page.keyboard.press('Tab')
	await expect(popover.getByRole('button').first()).toBeFocused()
	await page.keyboard.press('Shift+Tab')
	await expect(button).toBeFocused()
	await page.keyboard.press('Tab')
	await page.keyboard.press('Escape')
	await expect(popover).toBeHidden()
	await expect(button).toBeFocused()
	await expect(button).toHaveAttribute('aria-expanded', 'false')

	await button.press('Enter')
	await expect(popover).toBeVisible()
	await page.locator('#firstHeading').click()
	await expect(popover).toBeHidden()

	await button.press('Enter')
	await expect(popover).toBeVisible()
	await page.evaluate(() => window.convenientDiscussions.tests.controller.rebootPage())
	await expect(popover).toHaveCount(0)
})
