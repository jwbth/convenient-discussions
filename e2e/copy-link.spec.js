// @ts-check
import { test, expect } from '@playwright/test'

import { setupConvenientDiscussions, TEST_PAGES } from './helpers/test-utils.js'

test.describe('Copy link', () => {
	test.beforeEach(async ({ context }) => {
		// Grant clipboard permissions to the browser context
		await context.grantPermissions(['clipboard-read', 'clipboard-write'])
	})

	test('copying section link', async ({ page }) => {
		await setupConvenientDiscussions(page, { url: TEST_PAGES.JWBTH_TEST })

		const found = await page.evaluate((headline) => {
			const section = window.convenientDiscussions.sections?.find((s) => s.headline === headline)
			if (!section?.actionsElement) return false
			section.actionsElement.dataset.testSectionActions = headline

			return true
		}, 'Section 1')

		expect(found).toBe(true)

		const actionsContainer = page.locator('[data-test-section-actions="Section 1"]')
		const copyLinkButton = actionsContainer.locator('.oo-ui-buttonElement-button', {
			hasText: 'Copy link',
		})
		await expect(copyLinkButton).toBeVisible({ timeout: 5000 })
		await copyLinkButton.click()

		// Wait for the copy link dialog to appear.
		const dialog = page.getByRole('dialog', { name: 'Copy section link' })
		await expect(dialog).toBeVisible({ timeout: 10_000 })

		await page.keyboard.press('Escape')
		await expect(dialog).toBeHidden()
		await copyLinkButton.click()

		// Check fields
		const wikilinkInput = dialog.getByLabel('Wikilink from another page', { exact: true })
		await expect(wikilinkInput).toHaveValue('[[User talk:JWBTH/CD test page#Section 1]]')

		const wikilinkSamePageInput = dialog.getByLabel('Wikilink from the same page', { exact: true })
		await expect(wikilinkSamePageInput).toHaveValue('[[#Section 1]]')

		const permanentWikilinkInput = dialog.getByLabel('Permanent wikilink', { exact: true })
		await expect(permanentWikilinkInput).toHaveValue(
			/\[\[Special:GoToComment\/c-[^-]+-\d+-Section 1\]\]/,
		)

		const regularLinkInput = dialog.getByLabel('Regular link', { exact: true })
		await expect(regularLinkInput).toHaveValue(
			'https://test.wikipedia.org/wiki/User_talk:JWBTH/CD_test_page#Section_1',
		)

		const permanentLinkInput = dialog.getByLabel('Permanent link', { exact: true })
		await expect(permanentLinkInput).toHaveValue(
			/https:\/\/test\.wikipedia\.org\/wiki\/Special:GoToComment\/c-[^-]+-\d+-Section_1/,
		)

		// Click the first "Copy" button (for Wikilink)
		const firstCopyButton = dialog.getByRole('button', { name: 'Copy' }).first()
		await firstCopyButton.click()

		// Notification appears
		const notification = page.locator('.mw-notification')
		await expect(notification).toBeVisible({ timeout: 5000 })
		await expect(notification).toHaveText('The link has been copied to the clipboard.')

		// Dialog disappears
		await expect(dialog).toBeHidden()

		// Clipboard should have Wikilink
		const clipboardText = await page.evaluate(() => navigator.clipboard.readText())
		expect(clipboardText).toBe('[[User talk:JWBTH/CD test page#Section 1]]')
	})

	test('copying comment link', async ({ page }) => {
		await setupConvenientDiscussions(page, { url: TEST_PAGES.JWBTH_TEST })

		const commentInfo = await page.evaluate((text) => {
			const comment = window.convenientDiscussions.comments?.find((c) => {
				if (!c.elements) return false

				return c.elements.some((/** @type {HTMLElement} */ el) => el.textContent.includes(text))
			})
			if (!comment?.elements?.[0]) return null

			return { index: comment.index }
		}, 'child comment of comment to test buttons')

		if (!commentInfo) throw new Error('Comment not found')

		// Hover over the comment
		await page
			.locator(`.cd-comment-part-first[data-cd-comment-index="${commentInfo.index}"]`)
			.hover()

		const copyLinkButton = page
			.locator(
				`.cd-comment-overlay[data-cd-comment-index="${commentInfo.index}"] .cd-comment-button-ooui-icon-copylink, ` +
					`.cd-comment-part[data-cd-comment-index="${commentInfo.index}"] .cd-comment-timestamp`,
			)
			.first()

		await expect(copyLinkButton).toBeVisible({ timeout: 5000 })
		await copyLinkButton.click()

		// Wait for the copy link dialog to appear.
		const dialog = page.getByRole('dialog', { name: 'Copy comment link' })
		await expect(dialog).toBeVisible({ timeout: 10_000 })

		await expect(dialog.locator('.cdx-tabs')).toBeFocused()
		await page.keyboard.press('Escape')
		await expect(dialog).toBeHidden()
		await copyLinkButton.click()

		// Check initial fields
		const wikilinkInput = dialog.getByLabel('Wikilink from another page', { exact: true })
		// Editing the parent on the test wiki can change its signature timestamp.
		const wikilink = /^\[\[User talk:JWBTH\/CD test page#(c-Jack_who_built_the_house-20250827060900-Jack_who_built_the_house-\d{14})\|(Jack who built the house @ 06:09, 27 August 2025 \(UTC\))\]\]$/
		await expect(wikilinkInput).toHaveValue(wikilink)
		const [, commentId, label] = (await wikilinkInput.inputValue()).match(wikilink) ?? []

		const wikilinkSamePageInput = dialog.getByLabel('Wikilink from the same page', { exact: true })
		await expect(wikilinkSamePageInput).toHaveValue(
			`[[#${commentId}|${label}]]`,
		)

		const permanentWikilinkInput = dialog.getByLabel('Permanent wikilink', { exact: true })
		await expect(permanentWikilinkInput).toHaveValue(
			`[[Special:GoToComment/${commentId.replaceAll('_', ' ')}|${label}]]`,
		)

		const regularLinkInput = dialog.getByLabel('Regular link', { exact: true })
		await expect(regularLinkInput).toHaveValue(
			`${TEST_PAGES.JWBTH_TEST}#${commentId}`,
		)

		const permanentLinkInput = dialog.getByLabel('Permanent link', { exact: true })
		await expect(permanentLinkInput).toHaveValue(
			`https://test.wikipedia.org/wiki/Special:GoToComment/${commentId}`,
		)

		// The "Diff link" tab shows a progress bar until the diff loads.
		const diffTab = dialog.getByRole('tab', { name: 'Diff link', exact: true })

		await diffTab.click()
		await expect(diffTab).toHaveAttribute('aria-selected', 'true')

		// Check diff fields
		const diffLinkInput = dialog.getByRole('textbox', { name: 'Diff link', exact: true })
		await expect(diffLinkInput).toHaveValue(
			'https://test.wikipedia.org/w/index.php?title=User_talk:JWBTH/CD_test_page&diff=672403',
			{ timeout: 10_000 },
		)

		const shortDiffLinkInput = dialog.getByRole('textbox', { name: 'Short diff link', exact: true })
		await expect(shortDiffLinkInput).toHaveValue('https://test.wikipedia.org/?diff=672403')

		const diffWikilinkInput = dialog.getByRole('textbox', { name: 'Diff wikilink', exact: true })
		await expect(diffWikilinkInput).toHaveValue('[[Special:Diff/672403]]')

		// Check diff view elements
		const diffView = dialog.locator('.cd-diffView-diff')
		await expect(diffView).toBeVisible()
		await expect(diffView.locator('.cd-diffView-nextDiffLink')).toBeVisible()
		await expect(diffView.locator('.diff')).toBeVisible()
	})
})
