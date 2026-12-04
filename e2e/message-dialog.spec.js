// @ts-check
import { test, expect } from '@playwright/test'

import { interceptUserOptionWrites } from './helpers/mediawiki-api.js'
import { setupConvenientDiscussions, TEST_PAGES } from './helpers/test-utils.js'

const preCodexMediaWikiVersion = '1.43.0'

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
		await interceptUserOptionWrites(page)
		// Keep the onboarding and desktop notifications dialogs from showing at boot.
		await setupConvenientDiscussions(page, {
			url: TEST_PAGES.JWBTH_TEST,
			settings: { commentDisplay: 'spacious', desktopNotifications: 'none' },
		})
	})

	for (const legacy of [false, true]) {
		test(`${legacy ? 'OOUI' : 'Codex'} resolves a message with the picked action or dismissal`, async ({ page }) => {
			if (legacy) {
				await page.evaluate((version) => window.mw.config.set('wgVersion', version), preCodexMediaWikiVersion)
			}
			const dialog = page.getByRole('dialog').filter({
				has: page.getByText(/^(First|Second) question$/),
			})

			await showMessageDialog(page, 'First question')
			await expect(dialog).toHaveClass(legacy ? /\boo-ui-dialog\b/ : /\bcdx-dialog\b/)
			await dialog.getByRole('button', { name: 'No', exact: true }).click()
			await expect(dialog).toBeHidden()
			expect(await page.evaluate(() => window.messageDialogAction)).toBe('reject')

			await showMessageDialog(page, 'Second question')
			await expect(dialog.and(page.locator(':focus-within'))).toBeVisible()
			await page.keyboard.press('Escape')
			await expect(dialog).toBeHidden()
			expect(await page.evaluate(() => window.messageDialogAction)).toBeUndefined()
		})
	}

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

	for (const legacy of [false, true]) {
		test(`opens the comment diff with focus inside the ${legacy ? 'OOUI' : 'Codex'} dialog and no focused link`, async ({ page }) => {
			await page.evaluate((legacyVersion) => {
				if (legacyVersion) window.mw.config.set('wgVersion', legacyVersion)
				const comment = /** @type {import('../src/Comment.js').default} */ (
					/** @type {unknown} */ (window.convenientDiscussions.comments[0])
				)
				// Supply a diff without depending on the test page's revision history.
				const source = comment.getSourcePage()
				source.getRevisions = async () => []
				source.compareRevisions = async () => ''
				comment.scrubDiff = () => $('<div>').append($('<div class="diff-addedline">').text('A change'))
				comment.markAsChanged('changed', true, 1, /** @type {import('../src/updateChecker.js').CommentsData} */ ({}))
			}, legacy ? preCodexMediaWikiVersion : undefined)
			await page.locator('.cd-changeNote').getByRole('button', { name: 'Diff', exact: true }).first().press('Enter')
			const dialog = page.locator('.cd-dialog-message')
			const links = dialog.locator('.cd-commentDiffView-below').getByRole('link')
			await expect(links).toHaveCount(2)
			await expect(dialog.and(page.locator(':focus-within'))).toBeVisible()
			await expect(dialog.getByRole('link').and(dialog.locator(':focus'))).toHaveCount(0)
			if (!legacy) {
				await page.keyboard.press('Tab')
				await expect(links.first()).toBeFocused()
			}
			await page.keyboard.press('Escape')
			await expect(dialog).toBeHidden()
		})
	}

	for (const legacySettings of [false, true]) {
		test(`stacks over ${legacySettings ? 'OOUI' : 'Codex'} settings and restores focus`, async ({ page }) => {
			await page.evaluate(async (legacyVersion) => {
				const version = window.mw.config.get('wgVersion')
				if (legacyVersion) window.mw.config.set('wgVersion', legacyVersion)
				try {
					await window.convenientDiscussions.tests.showSettingsDialog('notifications')
				} finally {
					window.mw.config.set('wgVersion', version)
				}
			}, legacySettings ? preCodexMediaWikiVersion : undefined)
			const settingsDialog = page.locator('.cd-dialog-settings')
			await expect(settingsDialog).toBeVisible({ timeout: 10_000 })
			const search = settingsDialog.getByRole('searchbox')
			await search.focus()

			const dialog = page.getByRole('dialog', { name: 'Convenient Discussions', exact: true })
			await showMessageDialog(page, 'Question over the settings')
			await expect(dialog).toBeVisible({ timeout: 10_000 })
			await expect(dialog.and(page.locator(':focus-within'))).toBeVisible()
			await page.keyboard.press('Escape')
			await expect(dialog).toBeHidden()
			expect(await page.evaluate(() => window.messageDialogAction)).toBeUndefined()
			await expect(settingsDialog).toBeVisible()
			await expect(search).toBeFocused()

			await showMessageDialog(page, 'Another question over the settings')
			await dialog.getByRole('button', { name: 'Yes', exact: true }).click()
			expect(await page.evaluate(() => window.messageDialogAction)).toBe('accept')
			await expect(search).toBeFocused()
		})
	}
})
