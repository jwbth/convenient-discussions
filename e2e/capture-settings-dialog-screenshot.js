// With npm run dev running, run node e2e/capture-settings-dialog-screenshot.js.
// Captures both tabs using the browser tests' saved Test Wikipedia login.
import { fileURLToPath } from 'node:url'

import { chromium } from 'playwright'

import { loadScreenshotBuild, openScreenshotPage } from './helpers/screenshot-page.js'

const captures = [
	// Keep the insert-button examples in view below the newer comment-form controls.
	{ tab: 'Comment form', filename: 'settings-dialog-comment-form.png', height: '56.75rem' },
	{ tab: 'Talk page', filename: 'settings-dialog-talk-page.png', height: '' },
]

const browser = await chromium.launch({ channel: 'chrome' })
try {
	const page = await openScreenshotPage(browser)
	await loadScreenshotBuild(page, {
		cdLocalAutopreview: false,
		cdLocalWatchOnReply: true,
		cdLocalSubscribeOnReply: true,
		cdLocalShowToolbar: true,
		cdLocalAlwaysExpandAdvanced: false,
		cdLocalOutdent: true,
		cdLocalOutdentLevel: 15,
		cdLocalUseNativeAutocomplete: false,
		cdLocalAutocompleteTypes: ['mentions', 'commentLinks', 'wikilinks', 'templates', 'tags'],
		cdLocalUseTemplateData: true,
		cdLocalInsertButtons: ['{{Done}}.', '{{Not done}}.'],
	})
	await page.locator('.cd-section-bar').first().waitFor()
	await page.evaluate(() => window.convenientDiscussions.tests.showSettingsDialog())
	const dialog = page.getByRole('dialog', { name: 'Convenient Discussions settings' })
	const heading = dialog.getByRole('heading', { name: 'Convenient Discussions settings' })

	for (const { tab, filename, height } of captures) {
		await dialog.getByRole('tab', { name: tab, exact: true }).click()
		await dialog.evaluate((element, blockSize) => {
			element.style.blockSize = blockSize
		}, height)

		if (tab === 'Comment form') {
			// An unsaved change shows the primary Save action enabled, as in the reference.
			await dialog
				.getByRole('checkbox', { name: 'Preview the comment as I type', exact: true })
				.check()
		}
		await heading.click()
		await page.mouse.move(0, 0)
		const output = new URL(`../assets/${filename}`, import.meta.url)
		await dialog.screenshot({ path: fileURLToPath(output), animations: 'disabled' })
		console.log(`assets/${filename}`)
	}
} finally {
	await browser.close()
}
