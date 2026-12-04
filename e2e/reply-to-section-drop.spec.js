// @ts-check
import { expect, test } from '@playwright/test'

import { interceptUserOptionWrites } from './helpers/mediawiki-api.js'
import { setupConvenientDiscussions } from './helpers/test-utils.js'

test('dragging a link highlights only the reply to section button', async ({ page }) => {
	await interceptUserOptionWrites(page)
	await setupConvenientDiscussions(page)

	const row = page.locator('.cd-replyButtonWrapper').first()
	const button = row.getByRole('button')
	const dataTransfer = await page.evaluateHandle(() => {
		const data = new DataTransfer()
		data.setData('text/plain', 'https://test.wikipedia.org/')
		data.setData('text/uri-list', 'https://test.wikipedia.org/')

		return data
	})

	await row.dispatchEvent('dragover', { dataTransfer })
	await expect(button).not.toHaveCSS('outline-style', 'dashed')

	await button.dispatchEvent('dragover', { dataTransfer })
	await expect(button).toHaveCSS('outline-style', 'dashed')
	await expect(row.locator('.cd-section-button')).not.toHaveCSS('outline-style', 'dashed')

	const child = await button.locator('.oo-ui-labelElement-label').elementHandle()
	await button.dispatchEvent('dragleave', { dataTransfer, relatedTarget: child })
	await expect(button).toHaveCSS('outline-style', 'dashed')

	await button.dispatchEvent('dragleave', { dataTransfer })
	await expect(button).not.toHaveCSS('outline-style', 'dashed')
})
