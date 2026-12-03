// @ts-check
import { expect, test } from '@playwright/test'

import { getApiRequestParams, interceptUserOptionWrites, MEDIAWIKI_API } from './helpers/mediawiki-api.js'
import { openReplyForms, setupConvenientDiscussions, TEST_PAGES } from './helpers/test-utils.js'

const url = `${TEST_PAGES.JWBTH_TEST}?uselang=en`

test.beforeEach(async ({ page }) => {
	await interceptUserOptionWrites(page)
})

/** @param {import('@playwright/test').Page} page */
function setupUploadOnboarding(page) {
	return setupConvenientDiscussions(page, {
		url,
		settings: {
			'upload-onboarded': false,
			'manyForms-onboarded': true,
			'commentDisplay': 'spacious',
			'desktopNotifications': 'none',
		},
	})
}

/**
 * @param {import('@playwright/test').Page} page
 * @returns {Promise<unknown>}
 */
function getUploadOnboarded(page) {
	return page.evaluate(() => window.convenientDiscussions.settings.get('upload-onboarded'))
}

test('the dismiss button closes the onboarding popup for good', async ({ page }) => {
	await setupUploadOnboarding(page)
	await openReplyForms(page, [0])
	const popup = page.locator('.cdx-popover.cd-popup-onboarding')
	await expect(popup).toBeVisible({ timeout: 10_000 })

	await popup.getByRole('button', { name: 'Okay, got it' }).click()
	await expect(popup).toHaveCount(0)
	await expect.poll(() => getUploadOnboarded(page)).toBe(true)
})

test('the onboarding popup closes on a click elsewhere without counting as seen', async ({
	page,
}) => {
	await setupUploadOnboarding(page)
	await openReplyForms(page, [0])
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
	await openReplyForms(page, [2])
	await page.waitForTimeout(1000)
	await expect(popup).toHaveCount(0)
})

test('the keyboard moves between the comment input and the onboarding popup; Esc closes the popup, not the form', async ({ page }) => {
	await setupUploadOnboarding(page)
	await openReplyForms(page, [0])
	const popup = page.locator('.cdx-popover.cd-popup-onboarding')
	await expect(popup).toBeVisible({ timeout: 10_000 })

	// Tab moves the focus into the popup, Shift+Tab back to the comment input, not its toolbar.
	const commentInput = page.locator('.cd-commentForm textarea').first()
	await page.keyboard.press('Tab')
	await expect(popup.getByRole('button', { name: 'Okay, got it' })).toBeFocused()
	await page.keyboard.press('Shift+Tab')
	await expect(commentInput).toBeFocused()

	await page.keyboard.press('Escape')
	await expect(popup).toHaveCount(0)
	await expect(page.locator('.cd-commentForm')).toHaveCount(1)
	expect(await getUploadOnboarded(page)).toBe(false)
})

test('the spacious comments onboarding opens the linked settings above itself', async ({ page }) => {
	await page.route(MEDIAWIKI_API, async (route) => {
		const params = await getApiRequestParams(route.request())
		if (params.get('meta') !== 'userinfo' || !params.get('uiprop')?.includes('options')) {
			await route.fallback()

			return
		}
		const response = await route.fetch()
		const json = await response.json()
		const options = json.query.userinfo.options
		const settingsKey = 'userjs-convenientDiscussions-settings'
		options[settingsKey] = JSON.stringify({ ...JSON.parse(options[settingsKey] ?? '{}'), commentDisplay: null })
		await route.fulfill({ response, json })
	})
	await setupConvenientDiscussions(page, {
		url,
		settings: { commentDisplay: null, desktopNotifications: 'none' },
	})
	const onboarding = page.getByRole('dialog').filter({ hasText: 'comments have a refreshed, structured look' })
	const commentDisplay = onboarding.getByRole('button', { name: 'Comment display', exact: true })
	const allSettings = onboarding.getByRole('button', { name: 'settings', exact: true })
	const dialog = page.getByRole('dialog', { name: 'Convenient Discussions settings' })
	await commentDisplay.press('Enter')
	await expect(dialog.getByRole('radio', { name: /^Spacious/ })).toBeFocused()
	await page.keyboard.press('Escape')
	await expect(dialog).toBeHidden()
	await expect(commentDisplay).toBeFocused()

	await allSettings.press('Enter')
	await expect(dialog.getByRole('tab', { name: 'Talk page', exact: true })).toHaveAttribute(
		'aria-selected', 'true',
	)
	await page.keyboard.press('Escape')
	await expect(dialog).toBeHidden()
	await expect(allSettings).toBeFocused()
})
