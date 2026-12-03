// @ts-check
import { test, expect } from '@playwright/test'

import { setupConvenientDiscussions, TEST_PAGES } from './helpers/test-utils.js'

/**
 * Show a message dialog and keep the promise of the action it resolves with on the page.
 *
 * @param {import('@playwright/test').Page} page
 * @param {string} message
 */
async function showMessageDialog(page, message) {
	await page.evaluate((text) => {
		window.messageDialogAction = window.convenientDiscussions.tests.showMessageDialog(text, {
			primaryAction: { action: 'accept', label: 'Yes' },
			defaultAction: { action: 'reject', label: 'No' },
		})
	}, message)
}

test.describe('Message dialog', () => {
	test.beforeEach(async ({ page }) => {
		// Keep the onboarding and desktop notifications dialogs from showing at boot.
		await setupConvenientDiscussions(page, {
			url: TEST_PAGES.JWBTH_TEST,
			settings: { commentDisplay: 'spacious', desktopNotifications: 'none' },
		})
	})

	test('resolves with the action picked, or with undefined when dismissed with Esc', async ({ page }) => {
		const dialog = page.getByRole('dialog', { name: 'Convenient Discussions', exact: true })

		await showMessageDialog(page, 'First question')
		await dialog.getByRole('button', { name: 'No', exact: true }).click()
		await expect(dialog).toBeHidden()
		expect(await page.evaluate(() => window.messageDialogAction)).toBe('reject')

		await showMessageDialog(page, 'Second question')
		await expect(dialog).toBeVisible({ timeout: 10_000 })
		await page.keyboard.press('Escape')
		await expect(dialog).toBeHidden()
		expect(await page.evaluate(() => window.messageDialogAction)).toBeUndefined()
	})

	test('gives Esc back to the dialog below once the dialog above closes', async ({ page }) => {
		await page.evaluate(() => {
			window.belowMessageDialogAction = window.convenientDiscussions.tests.showMessageDialog('Below')
		})
		const below = page.getByRole('dialog').filter({ hasText: 'Below' })
		await expect(below).toBeVisible({ timeout: 10_000 })

		await showMessageDialog(page, 'Above')
		const above = page.getByRole('dialog').filter({ hasText: 'Above' })
		await expect(above).toBeVisible({ timeout: 10_000 })
		await above.getByRole('button', { name: 'No', exact: true }).click()
		await expect(above).toBeHidden()
		expect(await page.evaluate(() => window.messageDialogAction)).toBe('reject')

		await page.keyboard.press('Escape')
		await expect(below).toBeHidden()
		expect(await page.evaluate(() => window.belowMessageDialogAction)).toBeUndefined()
	})

	test('opens simultaneous messages in order and preserves HTML content', async ({ page }) => {
		await page.evaluate(() => {
			const showMessage = window.convenientDiscussions.tests.showMessageDialog
			window.belowMessageDialogAction = showMessage($('<b>').text('First message'))
			window.messageDialogAction = showMessage('Second message')
		})
		const above = page.getByRole('dialog').filter({ hasText: 'Second message' })
		await expect(above).toBeVisible({ timeout: 10_000 })
		await expect.poll(() => above.evaluate((node) => node.contains(document.activeElement))).toBe(true)
		await page.keyboard.press('Escape')
		await expect(above).toBeHidden()
		const below = page.getByRole('dialog').filter({ hasText: 'First message' })
		await expect(below.locator('b')).toHaveText('First message')
		await page.keyboard.press('Escape')
		await expect(below).toBeHidden()
	})

	test('shows above an open OOUI window and gives it back the focus', async ({ page }) => {
		await page.evaluate(() => window.convenientDiscussions.tests.showSettingsDialog('notifications'))
		const settingsDialog = page.locator('.cd-dialog-settings')
		await expect(settingsDialog).toBeVisible({ timeout: 10_000 })
		await settingsDialog.getByRole('searchbox').focus()

		const dialog = page.getByRole('dialog', { name: 'Convenient Discussions', exact: true })
		await showMessageDialog(page, 'Question over the settings')
		await expect(dialog).toBeVisible({ timeout: 10_000 })
		expect(await dialog.evaluate((element) => element.contains(document.activeElement))).toBe(true)
		await page.keyboard.press('Escape')
		await expect(dialog).toBeHidden()
		expect(await page.evaluate(() => window.messageDialogAction)).toBeUndefined()
		await expect(settingsDialog).toBeVisible()
		await expect(settingsDialog.getByRole('searchbox')).toBeFocused()

		await showMessageDialog(page, 'Another question over the settings')
		await expect(dialog).toBeVisible({ timeout: 10_000 })
		const isOnTop = await dialog.evaluate((element) => {
			// Hit testing skips inert elements, and the dialog makes the rest of the page inert.
			document.querySelectorAll('[inert]').forEach((inertElement) => {
				inertElement.removeAttribute('inert')
			})
			const rect = element.getBoundingClientRect()

			return element.contains(
				document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2),
			)
		})
		expect(isOnTop).toBe(true)

		await dialog.getByRole('button', { name: 'Yes', exact: true }).click()
		expect(await page.evaluate(() => window.messageDialogAction)).toBe('accept')
		await expect(settingsDialog.getByRole('searchbox')).toBeFocused()
	})
})
