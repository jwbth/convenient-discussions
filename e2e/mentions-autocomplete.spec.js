// @ts-check
import { expect, test } from '@playwright/test'

import { getSectionButtonContainer, setupConvenientDiscussions } from './helpers/test-utils.js'

test('the mention button offers user suggestions with native autocomplete enabled', async ({ page }) => {
	await setupConvenientDiscussions(page, {
		settings: { showToolbar: true, useCodeMirror: true, useNativeAutocomplete: true },
	})
	await getSectionButtonContainer(page, 'Section to add test comments')
		.locator('.cd-replyButtonWrapper a')
		.click()

	const form = page.locator('.cd-commentForm')
	const editor = form.locator('.cm-content')
	await expect(editor).toBeVisible()
	await form.locator('.tool[rel="mention"]').click()

	await expect(editor).toHaveText('@')
	const suggestion = page.locator('.tribute-container li.tribute-item.highlight')
	await expect(suggestion).toBeVisible()
	await editor.press('Enter')
	await expect(editor).toHaveText(/@\[\[User:.+\]\]/)

	await editor.press('End')
	await editor.press('Space')
	await editor.pressSequentially('[[Main Pa')
	await expect(form.locator('.cm-tooltip-autocomplete [role="option"]').first()).toBeVisible()
	await expect(suggestion).toBeHidden()
})
