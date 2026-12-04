// @ts-check
import { expect, test } from '@playwright/test'

import { createBaseGlobals } from '../src/loader/baseGlobals.js'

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
			'showToolbar': true,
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

/** @param {import('@playwright/test').Page} page */
function getUploadOnboardingPopup(page) {
	return page.locator('.cdx-popover.cd-popup-onboarding')
}

test.describe('Upload onboarding', () => {
	test.beforeEach(async ({ page }) => {
		await setupUploadOnboarding(page)
		await openReplyForms(page, [0])
		await expect(getUploadOnboardingPopup(page)).toBeVisible({ timeout: 10_000 })
	})

	test('the dismiss button closes the onboarding popup for good', async ({ page }) => {
		const popup = getUploadOnboardingPopup(page)

		await popup.getByRole('button', { name: 'Okay, got it' }).click()
		await expect(popup).toHaveCount(0)
		await expect.poll(() => getUploadOnboarded(page)).toBe(true)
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

test('the upload popup stays anchored after the edit form builds', async ({ page }) => {
	await setupUploadOnboarding(page)
	await page.locator('.cd-comment-menu').getByText('Edit', { exact: true }).first().click()
	const popup = getUploadOnboardingPopup(page)
	const anchor = page.locator('.cd-commentForm-commentInput')
	await expect(anchor.locator('.wikiEditor-ui-toolbar')).toBeVisible()
	await expect(anchor.locator('textarea').first()).toBeFocused()

	const arrow = popup.locator('.cdx-popover__arrow')
	const expectArrowAtAnchor = () => expect.poll(async () => {
		const [inputBox, arrowBox] = await Promise.all([anchor.boundingBox(), arrow.boundingBox()])
		if (!inputBox || !arrowBox) return Infinity
		const arrowX = arrowBox.x + arrowBox.width / 2
		const arrowY = arrowBox.y + arrowBox.height / 2
		const centerX = inputBox.x + inputBox.width / 2
		const centerY = inputBox.y + inputBox.height / 2
		return Math.min(
			Math.hypot(Math.abs(arrowX - centerX) - inputBox.width / 2, arrowY - centerY),
			Math.hypot(arrowX - centerX, Math.abs(arrowY - centerY) - inputBox.height / 2),
		)
	}).toBeLessThan(24)
	await expectArrowAtAnchor()

	// Move the bottom of the page without moving the anchor, as loading edit notices can do.
	await page.locator('#mw-content-text').evaluate((element) => {
		element.style.paddingBottom = '160px'
	})
	await expectArrowAtAnchor()
})

for (const legacy of [false, true]) {
	test(`${legacy ? 'OOUI' : 'Codex'} onboarding stays open on outside click and focus changes`, async ({ page }) => {
		await setupUploadOnboarding(page)
		if (legacy) await page.evaluate(() => window.mw.config.set('wgVersion', '1.43.0'))
		await openReplyForms(page, [0])
		const popup = page.locator(legacy ? '.oo-ui-popupWidget.cd-popup-onboarding' : '.cdx-popover.cd-popup-onboarding')
		const dismiss = popup.getByRole('button', { name: 'Okay, got it' })
		await dismiss.focus()
		await expect(dismiss).toBeFocused()

		const commentInput = page.locator('.cd-commentForm textarea').first()
		await commentInput.focus()
		await expect(commentInput).toBeFocused()
		await expect(popup).toBeVisible()

		const heading = page.locator('#firstHeading')
		await heading.evaluate((element) => { element.tabIndex = -1 })
		await heading.focus()
		await expect(heading).toBeFocused()
		await expect(popup).toBeVisible()
		await heading.click()
		await expect(popup).toBeVisible()

		await commentInput.press('Escape')
		await expect(popup).toHaveCount(0)
		await expect(page.locator('.cd-commentForm')).toHaveCount(1)
		expect(await getUploadOnboarded(page)).toBe(false)

		await openReplyForms(page, [2])
		await expect(popup).toHaveCount(0)
	})
}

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
	await expect(onboarding.locator(':focus')).toHaveCSS('outline-style', 'none')
	await page.keyboard.press('Tab')
	await expect(commentDisplay).toBeFocused()
	await page.keyboard.press('Enter')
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
