import { expect, test } from '@playwright/test'

import { interceptUserOptionWrites } from './helpers/mediawiki-api.js'
import { setupConvenientDiscussions } from './helpers/test-utils.js'

test('copies the reply-to template in the current author sort order', async ({ context, page }) => {
	await context.grantPermissions(['clipboard-read', 'clipboard-write'])
	await interceptUserOptionWrites(page)
	await setupConvenientDiscussions(page)

	await page.locator('.cd-section-metadata-authorcount-link').first().click()
	const popup = page.locator('.cd-popup-authors:visible')

	const copied = new Set()
	for (const sortLabel of ['By username', 'By comment count', 'By latest date']) {
		await popup.getByText(sortLabel, { exact: true }).click()
		const usernames = await popup
			.locator('li:visible')
			.evaluateAll((items) => items.map((item) => item.firstChild?.textContent?.trim()))
		expect(usernames.length).toBeGreaterThan(1)

		await popup.getByRole('button', {
			name: 'Copy wikitext that notifies all listed users when posted',
		}).click()
		const clipboard = await page.evaluate(() => navigator.clipboard.readText())
		expect(clipboard).toBe(`{{Ping|${usernames.join('|')}}}`)
		copied.add(clipboard)
	}

	expect(copied.size).toBeGreaterThan(1)
})
