// @ts-check
import { expect, test } from '@playwright/test'

import { createBaseGlobals } from '../src/loader/baseGlobals.js'

import { getApiRequestParams, interceptUserOptionWrites, MEDIAWIKI_API } from './helpers/mediawiki-api.js'
import { openReplyForms, setupConvenientDiscussions, TEST_PAGES } from './helpers/test-utils.js'

const url = `${TEST_PAGES.JWBTH_TEST}?uselang=en`

test.beforeEach(async ({ page }) => {
	await interceptUserOptionWrites(page)
})

/**
 * @param {import('@playwright/test').Page} page
 * @returns {Promise<unknown>}
 */
function getUploadOnboarded(page) {
	return page.evaluate(() => window.convenientDiscussions.settings.get('upload-onboarded'))
}

/** @param {import('@playwright/test').Page} page */
function getUploadOnboardingPopup(page) {
	return page.locator('.cdx-popover.cd-popup-onboarding')
}

test.describe('Upload onboarding', () => {
	test.beforeEach(async ({ page }) => {
		await setupConvenientDiscussions(page, {
			url,
			settings: {
				'upload-onboarded': false,
				'manyForms-onboarded': true,
				'commentDisplay': 'spacious',
				'desktopNotifications': 'none',
			},
		})
		await openReplyForms(page, [0])
		await expect(getUploadOnboardingPopup(page)).toBeVisible({ timeout: 10_000 })
	})

	test('the dismiss button closes the onboarding popup for good', async ({ page }) => {
		const popup = getUploadOnboardingPopup(page)

		await popup.getByRole('button', { name: 'Okay, got it' }).click()
		await expect(popup).toHaveCount(0)
		await expect.poll(() => getUploadOnboarded(page)).toBe(true)
	})

	test('the onboarding popup closes on a click elsewhere without counting as seen', async ({
		page,
	}) => {
		const popup = getUploadOnboardingPopup(page)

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
		const popup = getUploadOnboardingPopup(page)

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
})

test('the spacious comments onboarding opens the linked settings above itself', async ({ page }) => {
	const { settingsOptionName } = createBaseGlobals()
	await page.route(MEDIAWIKI_API, async (route) => {
		const params = await getApiRequestParams(route.request())
		if (params.get('meta') !== 'userinfo' || !params.get('uiprop')?.includes('options')) {
			await route.fallback()

			return
		}
		const response = await route.fetch()
		const json = await response.json()
		const options = json.query.userinfo.options
		options[settingsOptionName] = JSON.stringify({
			...JSON.parse(options[settingsOptionName] ?? '{}'),
			commentDisplay: null,
		})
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
